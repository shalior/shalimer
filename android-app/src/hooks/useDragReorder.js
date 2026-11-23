import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { moveIdToIndex } from '../context/todoState';

const prefersReducedMotion = () =>
  typeof window !== 'undefined' &&
  Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

function finishAnimations(el) {
  if (typeof el?.getAnimations !== 'function') return;
  for (const anim of el.getAnimations()) {
    try {
      anim.finish();
    } catch {
      // Ignore already-finished or cancelled animations
    }
  }
}

function animateFromRect(el, oldRect, newRect, { onFinish } = {}) {
  if (!el || !oldRect || !newRect || prefersReducedMotion() || typeof el.animate !== 'function') {
    onFinish?.();
    return;
  }
  const dx = oldRect.left - newRect.left;
  const dy = oldRect.top - newRect.top;
  if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) {
    onFinish?.();
    return;
  }
  finishAnimations(el);
  const anim = el.animate(
    [{ translate: `${dx}px ${dy}px` }, { translate: '0 0' }],
    { duration: 190, easing: 'cubic-bezier(0.2, 0, 0, 1)' }
  );
  if (onFinish) {
    anim.onfinish = onFinish;
    anim.oncancel = onFinish;
  }
}

function clearDropMarker(listEl) {
  if (!listEl) return;
  delete listEl.dataset.drop;
  listEl.style.removeProperty('--drop-x');
  listEl.style.removeProperty('--drop-y');
  listEl.style.removeProperty('--drop-w');
  listEl.style.removeProperty('--drop-h');
}

/**
 * Single-axis drag-hold-drop + keyboard grab-move-drop reordering hook.
 *
 * Follows modern web drag-and-drop ergonomics:
 * - Zero React re-renders per pointermove frame (transient coordinates stay in refs/DOM)
 * - Press-and-hold arming on clickable items (TagNav) so normal clicks and touch scrolls stay crisp
 * - Immediate drag on dedicated grip handles (TagModal)
 * - Real DOM element lifted in place (never cloned), fixed ::before/::after drop beam in gap
 * - Single-pointer tracking with pointer capture, RAF delta-time edge auto-scroll, Escape cancel
 * - FLIP animations on drop/cancel/keyboard moves, respecting prefers-reduced-motion
 */
export function useDragReorder({
  items,
  getId,
  getLabel,
  axis = 'horizontal',
  holdDelayMs = 180,
  touchHoldDelayMs = 220,
  dragDistancePx = 7,
  scrollContainerRef,
  listRef,
  onReorder,
  onStatus,
  disabled = false,
}) {
  const [armingId, setArmingId] = useState(null);
  const [draggingId, setDraggingId] = useState(null);
  const [keyboardGrabbedId, setKeyboardGrabbedId] = useState(null);
  const [liveMessage, setLiveMessage] = useState('');

  const itemNodesRef = useRef(new Map());
  const handleNodesRef = useRef(new Map());
  const sessionRef = useRef(null);
  const dragGenRef = useRef(0);
  const pendingFlipRef = useRef(null);
  const suppressClickUntilRef = useRef(0);
  const liveTimerRef = useRef(null);
  const keyboardInitialIdsRef = useRef(null);
  const keyboardInitialIndexRef = useRef(-1);
  const ignoreBlurRef = useRef(false);

  const latestRef = useRef({});
  latestRef.current = {
    items,
    getId,
    getLabel,
    axis,
    holdDelayMs,
    touchHoldDelayMs,
    dragDistancePx,
    scrollContainerRef,
    listRef,
    onReorder,
    onStatus,
    disabled,
    keyboardGrabbedId,
  };

  const announce = useCallback((text) => {
    if (!text) return;
    if (liveTimerRef.current) clearTimeout(liveTimerRef.current);
    setLiveMessage('');
    liveTimerRef.current = setTimeout(() => {
      setLiveMessage(text);
      liveTimerRef.current = null;
    }, 30);
  }, []);

  const getListEl = useCallback(() => {
    const { listRef: lRef, scrollContainerRef: sRef } = latestRef.current;
    return lRef?.current || sRef?.current || null;
  }, []);

  const getScrollEl = useCallback(() => {
    const { scrollContainerRef: sRef, listRef: lRef } = latestRef.current;
    return sRef?.current || lRef?.current || null;
  }, []);

  const registerItem = useCallback((id) => (node) => {
    const key = String(id);
    if (node) {
      itemNodesRef.current.set(key, node);
    } else {
      itemNodesRef.current.delete(key);
    }
  }, []);

  const registerHandle = useCallback((id) => (node) => {
    const key = String(id);
    if (node) {
      handleNodesRef.current.set(key, node);
    } else {
      handleNodesRef.current.delete(key);
    }
  }, []);

  const captureRects = useCallback((targetItems, idFn) => {
    const rects = new Map();
    for (const item of targetItems) {
      const id = idFn(item);
      const el = itemNodesRef.current.get(String(id));
      if (el) {
        finishAnimations(el);
        rects.set(String(id), el.getBoundingClientRect());
      }
    }
    return rects;
  }, []);

  const teardownPointerSession = useCallback(() => {
    const session = sessionRef.current;
    if (!session) return;
    sessionRef.current = null;

    if (session.holdTimer) {
      clearTimeout(session.holdTimer);
      session.holdTimer = null;
    }
    if (session.rafId) {
      cancelAnimationFrame(session.rafId);
      session.rafId = null;
    }

    if (session.listeners) {
      const { onMove, onUp, onCancel, onKeyDown, onLostCapture } = session.listeners;
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerup', onUp);
      document.removeEventListener('pointercancel', onCancel);
      document.removeEventListener('keydown', onKeyDown, true);
      if (session.captureEl && onLostCapture) {
        session.captureEl.removeEventListener('lostpointercapture', onLostCapture);
      }
    }

    if (session.captureEl && typeof session.captureEl.releasePointerCapture === 'function') {
      try {
        if (session.captureEl.hasPointerCapture?.(session.pointerId)) {
          session.captureEl.releasePointerCapture(session.pointerId);
        }
      } catch {
        // Ignore if capture was already released
      }
    }

    document.documentElement.classList.remove('is-reordering-tag');
    clearDropMarker(getListEl());

    setArmingId(null);
    setDraggingId(null);
  }, [getListEl]);

  useEffect(() => {
    return () => {
      teardownPointerSession();
      if (liveTimerRef.current) clearTimeout(liveTimerRef.current);
    };
  }, [teardownPointerSession]);

  // Execute FLIP animations immediately after React commits a reordered DOM.
  const orderKey = items.map((item) => String(getId(item))).join(',');
  useLayoutEffect(() => {
    const flip = pendingFlipRef.current;
    if (!flip) return;
    pendingFlipRef.current = null;

    const { rects, movedId, dragGen, refocusHandleId } = flip;
    const movedKey = movedId != null ? String(movedId) : null;
    const movedEl = movedKey ? itemNodesRef.current.get(movedKey) : null;

    // Keep the moved item in view before starting FLIP translate animations.
    if (movedEl) {
      movedEl.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    }

    if (refocusHandleId != null) {
      const handleEl = handleNodesRef.current.get(String(refocusHandleId));
      if (handleEl && document.activeElement !== handleEl) {
        ignoreBlurRef.current = true;
        handleEl.focus({ preventScroll: true });
        ignoreBlurRef.current = false;
      }
    }

    if (prefersReducedMotion()) return;

    for (const [key, oldRect] of rects.entries()) {
      const el = itemNodesRef.current.get(key);
      if (!el) continue;
      finishAnimations(el);
      const newRect = el.getBoundingClientRect();
      const isMoved = key === movedKey;
      if (isMoved) {
        el.dataset.settling = 'true';
      }
      animateFromRect(el, oldRect, newRect, {
        onFinish: isMoved
          ? () => {
              if (dragGenRef.current === dragGen) {
                delete el.dataset.settling;
              }
            }
          : undefined,
      });
    }
  }, [orderKey]);

  const updateDragVisuals = useCallback(
    (session) => {
      const { items: curItems, getId: idFn, axis: curAxis } = latestRef.current;
      const scrollEl = getScrollEl();
      const listEl = getListEl();
      const itemEl = session.itemEl;
      if (!itemEl || !listEl) return;

      const isHorizontal = curAxis === 'horizontal';
      const currentScroll = scrollEl ? (isHorizontal ? scrollEl.scrollLeft : scrollEl.scrollTop) : 0;
      const scrollDelta = currentScroll - session.initialScroll;

      const tx = isHorizontal ? session.lastX - session.startX + scrollDelta : 0;
      const ty = isHorizontal ? 0 : session.lastY - session.startY + scrollDelta;
      session.tx = tx;
      session.ty = ty;
      itemEl.style.translate = `${tx}px ${ty}px`;

      // Measure layout rects (subtract active drag translate from the dragged item so its slot stays fixed)
      const isRtl =
        isHorizontal &&
        typeof getComputedStyle === 'function' &&
        getComputedStyle(listEl).direction === 'rtl';

      const slotRects = [];
      let fromIndex = -1;
      for (let i = 0; i < curItems.length; i++) {
        const id = idFn(curItems[i]);
        const key = String(id);
        const el = itemNodesRef.current.get(key);
        if (!el) continue;
        const raw = el.getBoundingClientRect();
        const isDragged = key === String(session.itemId);
        if (isDragged) fromIndex = slotRects.length;
        const rect = isDragged
          ? {
              left: raw.left - tx,
              right: raw.right - tx,
              top: raw.top - ty,
              bottom: raw.bottom - ty,
              width: raw.width,
              height: raw.height,
            }
          : raw;
        slotRects.push(rect);
      }

      if (slotRects.length < 2 || fromIndex < 0) {
        session.insertIndex = fromIndex;
        clearDropMarker(listEl);
        return;
      }

      const containerRect = (scrollEl || listEl).getBoundingClientRect();
      const pointerPos = isHorizontal
        ? clamp(session.lastX, containerRect.left, containerRect.right)
        : clamp(session.lastY, containerRect.top, containerRect.bottom);

      let insertIndex = slotRects.length;
      for (let i = 0; i < slotRects.length; i++) {
        const r = slotRects[i];
        const mid = isHorizontal ? r.left + r.width / 2 : r.top + r.height / 2;
        const past = isRtl ? pointerPos > mid : pointerPos < mid;
        if (past) {
          insertIndex = i;
          break;
        }
      }

      session.fromIndex = fromIndex;
      session.insertIndex = insertIndex;

      // Skip no-op drops (same slot as the dragged item)
      if (insertIndex === fromIndex || insertIndex === fromIndex + 1) {
        clearDropMarker(listEl);
        return;
      }

      const prevRect = insertIndex > 0 ? slotRects[insertIndex - 1] : null;
      const nextRect = insertIndex < slotRects.length ? slotRects[insertIndex] : null;
      const refRect = nextRect || prevRect;
      if (!refRect) {
        clearDropMarker(listEl);
        return;
      }

      if (isHorizontal) {
        let x;
        if (prevRect && nextRect) {
          x = isRtl ? (prevRect.left + nextRect.right) / 2 : (prevRect.right + nextRect.left) / 2;
        } else if (nextRect) {
          x = isRtl ? nextRect.right + 3 : nextRect.left - 3;
        } else {
          x = isRtl ? prevRect.left - 3 : prevRect.right + 3;
        }
        x = clamp(x, containerRect.left + 2, containerRect.right - 2);
        listEl.dataset.drop = 'horizontal';
        listEl.style.setProperty('--drop-x', `${Math.round(x)}px`);
        listEl.style.setProperty('--drop-y', `${Math.round(refRect.top)}px`);
        listEl.style.setProperty('--drop-w', '2px');
        listEl.style.setProperty('--drop-h', `${Math.round(refRect.height)}px`);
      } else {
        let y;
        if (prevRect && nextRect) {
          y = (prevRect.bottom + nextRect.top) / 2;
        } else if (nextRect) {
          y = nextRect.top - 3;
        } else {
          y = prevRect.bottom + 3;
        }
        y = clamp(y, containerRect.top + 2, containerRect.bottom - 2);
        listEl.dataset.drop = 'vertical';
        listEl.style.setProperty('--drop-x', `${Math.round(refRect.left)}px`);
        listEl.style.setProperty('--drop-y', `${Math.round(y)}px`);
        listEl.style.setProperty('--drop-w', `${Math.round(refRect.width)}px`);
        listEl.style.setProperty('--drop-h', '2px');
      }
    },
    [getListEl, getScrollEl]
  );

  const startAutoScrollLoop = useCallback(
    (session) => {
      if (typeof requestAnimationFrame !== 'function') return;
      let lastTime = performance.now();

      const step = (now) => {
        if (sessionRef.current !== session || !session.active) return;
        const dt = Math.min(0.05, Math.max(0, (now - lastTime) / 1000));
        lastTime = now;

        const scrollEl = getScrollEl();
        if (scrollEl) {
          const isHorizontal = latestRef.current.axis === 'horizontal';
          const rect = scrollEl.getBoundingClientRect();
          const containerSize = isHorizontal ? rect.width : rect.height;
          const itemSize = session.itemSize || 48;
          const edgeZone = Math.min(itemSize, containerSize / 3);
          const pointer = isHorizontal ? session.lastX : session.lastY;
          const startEdge = isHorizontal ? rect.left : rect.top;
          const endEdge = isHorizontal ? rect.right : rect.bottom;

          let speed = 0;
          if (edgeZone > 0) {
            if (pointer < startEdge + edgeZone) {
              const depth = (startEdge + edgeZone - pointer) / edgeZone;
              speed = -Math.min(720, Math.max(80, depth * 420));
            } else if (pointer > endEdge - edgeZone) {
              const depth = (pointer - (endEdge - edgeZone)) / edgeZone;
              speed = Math.min(720, Math.max(80, depth * 420));
            }
          }

          if (speed !== 0) {
            const delta = speed * dt;
            const prevScroll = isHorizontal ? scrollEl.scrollLeft : scrollEl.scrollTop;
            if (isHorizontal) {
              scrollEl.scrollLeft += delta;
            } else {
              scrollEl.scrollTop += delta;
            }
            const nextScroll = isHorizontal ? scrollEl.scrollLeft : scrollEl.scrollTop;
            if (nextScroll !== prevScroll) {
              updateDragVisuals(session);
            }
          }
        }

        session.rafId = requestAnimationFrame(step);
      };

      session.rafId = requestAnimationFrame(step);
    },
    [getScrollEl, updateDragVisuals]
  );

  const animateBackInPlace = useCallback((itemEl, releasedRect, dragGen) => {
    if (!itemEl || !releasedRect) return;
    itemEl.style.translate = '';
    itemEl.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    if (prefersReducedMotion()) return;
    const homeRect = itemEl.getBoundingClientRect();
    itemEl.dataset.settling = 'true';
    animateFromRect(itemEl, releasedRect, homeRect, {
      onFinish: () => {
        if (dragGenRef.current === dragGen) {
          delete itemEl.dataset.settling;
        }
      },
    });
  }, []);

  const handlePointerDown = useCallback(
    (e, item, index) => {
      const {
        items: curItems,
        getId: idFn,
        getLabel: labelFn,
        axis: curAxis,
        holdDelayMs: holdMs,
        touchHoldDelayMs: touchHoldMs,
        dragDistancePx: distPx,
        onReorder: reorderCb,
        onStatus: statusCb,
        disabled: isDisabled,
      } = latestRef.current;

      if (isDisabled || curItems.length < 2) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (sessionRef.current) return;

      const itemId = idFn(item);
      const itemEl = itemNodesRef.current.get(String(itemId)) || e.currentTarget;
      const captureEl = e.currentTarget;
      if (!itemEl) return;

      const isHorizontal = curAxis === 'horizontal';
      const scrollEl = getScrollEl();
      const itemRect = itemEl.getBoundingClientRect();
      const delay = e.pointerType === 'touch' ? touchHoldMs : holdMs;

      // Cancel any keyboard grab session when starting a pointer drag
      if (latestRef.current.keyboardGrabbedId != null) {
        setKeyboardGrabbedId(null);
        keyboardInitialIdsRef.current = null;
      }

      const dragGen = ++dragGenRef.current;
      delete itemEl.dataset.settling;
      finishAnimations(itemEl);

      const session = {
        dragGen,
        pointerId: e.pointerId,
        pointerType: e.pointerType || 'mouse',
        itemId,
        item,
        fromIndex: index,
        insertIndex: index,
        startX: e.clientX,
        startY: e.clientY,
        lastX: e.clientX,
        lastY: e.clientY,
        tx: 0,
        ty: 0,
        itemEl,
        captureEl,
        itemSize: isHorizontal ? itemRect.width : itemRect.height,
        initialScroll: scrollEl ? (isHorizontal ? scrollEl.scrollLeft : scrollEl.scrollTop) : 0,
        active: false,
        holdTimer: null,
        rafId: null,
        listeners: null,
      };
      sessionRef.current = session;

      const activateDrag = () => {
        if (sessionRef.current !== session || session.active) return;
        session.active = true;
        if (session.holdTimer) {
          clearTimeout(session.holdTimer);
          session.holdTimer = null;
        }
        // Re-anchor start scroll if user scrolled slightly before arming completed
        const curScrollEl = getScrollEl();
        session.initialScroll = curScrollEl
          ? isHorizontal
            ? curScrollEl.scrollLeft
            : curScrollEl.scrollTop
          : 0;

        if (typeof captureEl.setPointerCapture === 'function') {
          try {
            captureEl.setPointerCapture(session.pointerId);
          } catch {
            // Pointer capture can fail in synthetic/test events
          }
        }
        if (session.pointerType === 'touch' && typeof navigator !== 'undefined') {
          try {
            navigator.vibrate?.(12);
          } catch {
            // Ignore vibration permission errors
          }
        }

        document.documentElement.classList.add('is-reordering-tag');
        setArmingId(null);
        setDraggingId(itemId);
        updateDragVisuals(session);
        startAutoScrollLoop(session);
      };

      const cancelDrag = (announceCancel = true) => {
        if (sessionRef.current !== session) return;
        const wasActive = session.active;
        const releasedRect = wasActive ? session.itemEl.getBoundingClientRect() : null;
        teardownPointerSession();
        if (wasActive) {
          suppressClickUntilRef.current = Date.now() + 250;
          animateBackInPlace(session.itemEl, releasedRect, session.dragGen);
          if (announceCancel) {
            const label = labelFn ? labelFn(session.item) : 'item';
            announce(`Reordering ${label} cancelled.`);
            statusCb?.('Tag reorder cancelled.');
          }
        }
      };

      const finishDrag = () => {
        if (sessionRef.current !== session) return;
        if (!session.active) {
          // Released before hold/drag threshold — let normal click proceed!
          teardownPointerSession();
          return;
        }

        suppressClickUntilRef.current = Date.now() + 250;
        const { items: dropItems, getId: dropGetId, getLabel: dropGetLabel } = latestRef.current;
        const ids = dropItems.map(dropGetId);
        const nextIds = moveIdToIndex(ids, session.itemId, session.insertIndex);
        const didMove = nextIds !== ids;
        const releasedRect = session.itemEl.getBoundingClientRect();

        if (didMove) {
          // Capture all sibling rects (including the dragged item's released visual rect) before clearing translate
          const beforeRects = captureRects(dropItems, dropGetId);
          beforeRects.set(String(session.itemId), releasedRect);
          session.itemEl.style.translate = '';
          teardownPointerSession();

          const newIndex = nextIds.indexOf(session.itemId);
          pendingFlipRef.current = {
            rects: beforeRects,
            movedId: session.itemId,
            dragGen: session.dragGen,
            refocusHandleId: null,
          };

          const label = dropGetLabel ? dropGetLabel(session.item) : 'item';
          announce(`Moved ${label} to position ${newIndex + 1} of ${nextIds.length}.`);
          reorderCb?.(nextIds, session.item, newIndex);
        } else {
          teardownPointerSession();
          animateBackInPlace(session.itemEl, releasedRect, session.dragGen);
        }
      };

      const onMove = (ev) => {
        if (sessionRef.current !== session || ev.pointerId !== session.pointerId) return;
        session.lastX = ev.clientX;
        session.lastY = ev.clientY;

        if (!session.active) {
          const dx = ev.clientX - session.startX;
          const dy = ev.clientY - session.startY;
          const dist = Math.hypot(dx, dy);

          if (session.pointerType === 'touch') {
            // Movement before hold timer fires means user is scrolling the bar — cancel arming!
            if (dist > 8) {
              teardownPointerSession();
            }
            return;
          }

          // Mouse/pen: dragging past threshold along the drag axis also lifts smoothly
          const axisDist = isHorizontal ? Math.abs(dx) : Math.abs(dy);
          if (axisDist >= distPx) {
            activateDrag();
          }
          return;
        }

        if (ev.cancelable) ev.preventDefault();
        updateDragVisuals(session);
      };

      const onUp = (ev) => {
        if (sessionRef.current !== session || ev.pointerId !== session.pointerId) return;
        finishDrag();
      };

      const onCancel = (ev) => {
        if (sessionRef.current !== session || ev.pointerId !== session.pointerId) return;
        cancelDrag(true);
      };

      const onLostCapture = (ev) => {
        if (sessionRef.current !== session || ev.pointerId !== session.pointerId) return;
        if (session.active) {
          cancelDrag(false);
        }
      };

      const onKeyDown = (ev) => {
        if (sessionRef.current !== session || !session.active) return;
        if (ev.key === 'Escape') {
          ev.preventDefault();
          ev.stopPropagation();
          ev.stopImmediatePropagation?.();
          cancelDrag(true);
        }
      };

      session.listeners = { onMove, onUp, onCancel, onKeyDown, onLostCapture };
      document.addEventListener('pointermove', onMove, { passive: false });
      document.addEventListener('pointerup', onUp);
      document.addEventListener('pointercancel', onCancel);
      document.addEventListener('keydown', onKeyDown, true);
      captureEl.addEventListener('lostpointercapture', onLostCapture);

      if (delay <= 0) {
        e.preventDefault();
        activateDrag();
      } else {
        setArmingId(itemId);
        session.holdTimer = setTimeout(activateDrag, delay);
      }
    },
    [
      announce,
      animateBackInPlace,
      captureRects,
      getScrollEl,
      startAutoScrollLoop,
      teardownPointerSession,
      updateDragVisuals,
    ]
  );

  // Keyboard grab-move-drop handler for dedicated drag handles
  const handleKeyDown = useCallback(
    (e, item, index) => {
      const {
        items: curItems,
        getId: idFn,
        getLabel: labelFn,
        axis: curAxis,
        onReorder: reorderCb,
        onStatus: statusCb,
        disabled: isDisabled,
        keyboardGrabbedId: grabbedId,
      } = latestRef.current;

      if (isDisabled || curItems.length < 2) return;
      const itemId = idFn(item);
      const label = labelFn ? labelFn(item) : 'item';
      const isGrabbed = grabbedId === itemId;

      if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        if (isGrabbed) {
          setKeyboardGrabbedId(null);
          keyboardInitialIdsRef.current = null;
          keyboardInitialIndexRef.current = -1;
          announce(`Dropped ${label} at position ${index + 1} of ${curItems.length}.`);
        } else {
          keyboardInitialIdsRef.current = curItems.map(idFn);
          keyboardInitialIndexRef.current = index;
          setKeyboardGrabbedId(itemId);
          const dirs = curAxis === 'horizontal' ? 'Left or Right arrow' : 'Up or Down arrow';
          announce(`Grabbed ${label}, position ${index + 1} of ${curItems.length}. Use ${dirs} to move, Space to drop, Escape to cancel.`);
        }
        return;
      }

      if (!isGrabbed) return;

      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        e.nativeEvent?.stopPropagation?.();
        e.nativeEvent?.stopImmediatePropagation?.();
        const originalIds = keyboardInitialIdsRef.current;
        const originalIndex = keyboardInitialIndexRef.current;
        setKeyboardGrabbedId(null);
        keyboardInitialIdsRef.current = null;
        keyboardInitialIndexRef.current = -1;

        if (originalIds) {
          const currentIds = curItems.map(idFn);
          const changed = originalIds.some((id, i) => id !== currentIds[i]);
          if (changed) {
            const dragGen = ++dragGenRef.current;
            pendingFlipRef.current = {
              rects: captureRects(curItems, idFn),
              movedId: itemId,
              dragGen,
              refocusHandleId: itemId,
            };
            reorderCb?.(originalIds, item, originalIndex);
          }
        }
        announce(`Reordering ${label} cancelled.`);
        statusCb?.('Tag reorder cancelled.');
        return;
      }

      const isHorizontal = curAxis === 'horizontal';
      const listEl = getListEl();
      const isRtl =
        isHorizontal &&
        listEl &&
        typeof getComputedStyle === 'function' &&
        getComputedStyle(listEl).direction === 'rtl';

      let delta = 0;
      if (isHorizontal) {
        if (e.key === 'ArrowLeft') delta = isRtl ? 1 : -1;
        else if (e.key === 'ArrowRight') delta = isRtl ? -1 : 1;
      } else {
        if (e.key === 'ArrowUp') delta = -1;
        else if (e.key === 'ArrowDown') delta = 1;
      }

      if (delta === 0) return;
      e.preventDefault();
      e.stopPropagation();

      const nextIndex = index + delta;
      if (nextIndex < 0 || nextIndex >= curItems.length) return;

      const ids = curItems.map(idFn);
      const insertIndex = delta > 0 ? nextIndex + 1 : nextIndex;
      const nextIds = moveIdToIndex(ids, itemId, insertIndex);
      if (nextIds === ids) return;

      const dragGen = ++dragGenRef.current;
      pendingFlipRef.current = {
        rects: captureRects(curItems, idFn),
        movedId: itemId,
        dragGen,
        refocusHandleId: itemId,
      };
      announce(`Moved ${label} to position ${nextIndex + 1} of ${curItems.length}.`);
      reorderCb?.(nextIds, item, nextIndex);
    },
    [announce, captureRects, getListEl]
  );

  const handleBlur = useCallback((item) => {
    if (ignoreBlurRef.current) return;
    const { getId: idFn, keyboardGrabbedId: grabbedId } = latestRef.current;
    if (grabbedId != null && grabbedId === idFn(item)) {
      setKeyboardGrabbedId(null);
      keyboardInitialIdsRef.current = null;
      keyboardInitialIndexRef.current = -1;
    }
  }, []);

  const shouldSuppressClick = useCallback(() => {
    if (Date.now() < suppressClickUntilRef.current) {
      suppressClickUntilRef.current = 0;
      return true;
    }
    return false;
  }, []);

  return {
    armingId,
    draggingId,
    keyboardGrabbedId,
    isDragging: draggingId != null,
    liveMessage,
    registerItem,
    registerHandle,
    handlePointerDown,
    handleKeyDown,
    handleBlur,
    shouldSuppressClick,
  };
}

import React, { useState, useRef, useEffect } from 'react';

export function InlineEditInput({ initialValue, onCommit, onCancel, className = '' }) {
  const [draft, setDraft] = useState(initialValue);
  const inputRef = useRef(null);
  const cancelledRef = useRef(false);

  useEffect(() => {
    cancelledRef.current = false;
    setDraft(initialValue);
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    });
  }, [initialValue]);

  const handleCommit = () => {
    if (cancelledRef.current) return;
    cancelledRef.current = true;
    onCommit(draft.trim());
  };

  const handleCancel = () => {
    cancelledRef.current = true;
    onCancel();
  };

  const handleKeyDown = (e) => {
    if (e.nativeEvent?.isComposing || e.keyCode === 229) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      handleCommit();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      handleCancel();
    }
  };

  return (
    <input
      ref={inputRef}
      type="text"
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onKeyDown={handleKeyDown}
      onBlur={handleCommit}
      onClick={(e) => e.stopPropagation()}
      className={className}
    />
  );
}

import React, { memo, useCallback } from 'react';
import { useTodo } from '../context/TodoContext';

export const AttachmentItem = memo(function AttachmentItem({ attachment, index, isSelected }) {
  const { setSelected, openAttachmentFile } = useTodo();

  const handleClick = useCallback(() => {
    setSelected(index);
  }, [index, setSelected]);

  const handleDoubleClick = useCallback(
    (e) => {
      e.stopPropagation();
      openAttachmentFile(attachment);
    },
    [openAttachmentFile, attachment]
  );

  const ext = (attachment.name.split('.').pop() || '').toUpperCase();

  const className = [
    'item-attachment',
    'group flex items-center gap-2.5 pl-6 pr-3 py-1 rounded-md cursor-pointer text-xs text-accent transition-all duration-75 border-l-2',
    isSelected
      ? 'selected bg-selected/80 border-accent/80'
      : 'border-transparent hover:bg-selected/30',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <li
      className={className}
      onClick={handleClick}
      onDoubleClick={handleDoubleClick}
      title="Double-click or press Enter to open"
    >
      <span className="attachment-icon flex-none text-xs select-none opacity-80 group-hover:opacity-100">
        📎
      </span>
      {ext && ext.length <= 4 && (
        <span className="px-1 py-0.2 rounded bg-accent/15 text-accent border border-accent/30 text-[10px] font-mono shrink-0 select-none uppercase font-semibold">
          {ext}
        </span>
      )}
      <span className="text attachment-name break-all font-mono hover:underline text-fg/90">
        {attachment.name}
      </span>
      <span className="ml-auto text-[10px] text-muted opacity-0 group-hover:opacity-100 transition-opacity font-mono select-none">
        Enter to open
      </span>
    </li>
  );
});

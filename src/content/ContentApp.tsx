import React, { useEffect, useRef } from 'react';
import { DraggableLogo } from '../components/DraggableLogo';
import { HighlightsDrawer } from '../components/HighlightsDrawer';
import { HighlightTooltip } from '../components/HighlightTooltip';
import { AskPanel } from '../components/AskPanel';
import { SelectionAskIcon } from '../components/SelectionAskIcon';
import { SelectionPlusIcon } from '../components/SelectionPlusIcon';
import { useSelectionHandler } from './useSelectionHandler';
import { useDrawerStore } from '@/store/drawerStore';
import {
  hideSelectionPreview,
  recolorHighlightMarks,
  removeHighlightMarks,
  restoreHighlights,
  showSelectionPreview,
} from './pageHighlighter';

export const ContentApp: React.FC = () => {
  const { selectionState, handleSaveHighlight, handleAsk, isSaving } = useSelectionHandler();
  const drawerOpen = useDrawerStore((s) => s.isOpen);

  // React layer for page marks: restore saved highlights on load, remove marks of deleted ones
  const allHighlights = useDrawerStore((s) => s.allHighlights);
  const prevIdsRef = useRef<Set<string>>(new Set());
  const prevColorsRef = useRef<Map<string, string>>(new Map());

  useEffect(() => {
    const currentIds = new Set(allHighlights.map((h) => h.id));
    for (const id of prevIdsRef.current) {
      if (!currentIds.has(id)) {
        removeHighlightMarks(id);
      }
    }
    prevIdsRef.current = currentIds;
    const prevColors = prevColorsRef.current;
    for (const h of allHighlights) {
      const before = prevColors.get(h.id);
      if (before !== undefined && before !== h.color) recolorHighlightMarks(h.id, h.color);
    }
    prevColorsRef.current = new Map(allHighlights.map((h) => [h.id, h.color]));
    restoreHighlights(allHighlights);
  }, [allHighlights]);

  return (
    <>
      <DraggableLogo />
      <HighlightsDrawer />
      <HighlightTooltip />
      <AskPanel />
      <SelectionPlusIcon
        visible={selectionState.visible && selectionState.canHighlight}
        x={selectionState.x}
        y={selectionState.y}
        onClick={handleSaveHighlight}
        disabled={isSaving}
        onHoverStart={showSelectionPreview}
        onHoverEnd={hideSelectionPreview}
      />
      <SelectionAskIcon
        visible={selectionState.visible && selectionState.askable && !drawerOpen}
        x={selectionState.x + (selectionState.canHighlight ? 38 : 0)} // 30px icon + 8px gap
        y={selectionState.y}
        onClick={(e) => handleAsk(e.clientX)}
      />
    </>
  );
};

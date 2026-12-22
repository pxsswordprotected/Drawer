import React, { useState } from 'react';
import { useDrawerStore } from '@/store/drawerStore';
import type { Highlight } from '@/shared/types';
import { PageOptions } from './PageOptions';
import { RenameField } from './ui/RenameField';
import styles from './HighlightsDrawer.module.css';

interface PageTitleProps {
  url: string;
  title: string; // What the header shows now (custom title, else the saved one)
  highlights: Highlight[]; // Every highlight saved on the page
  isCollapsed: boolean;
  menuEnabled: boolean; // False in export mode: right-click is left to the browser
}

/**
 * A page group's title in the drawer, with the page's options menu. Renaming (from the menu) turns
 * the title into a text field; an empty title goes back to the title saved with the page.
 */
export const PageTitle: React.FC<PageTitleProps> = ({
  url,
  title,
  highlights,
  isCollapsed,
  menuEnabled,
}) => {
  const [renaming, setRenaming] = useState(false);
  const setPageTitle = useDrawerStore((s) => s.setPageTitle);

  return (
    <>
      {renaming ? (
        <RenameField
          title={title}
          size="body"
          active={!isCollapsed}
          onDone={(next) => {
            setRenaming(false);
            if (next !== null) void setPageTitle(url, next);
          }}
        />
      ) : (
        <p
          data-page-title
          className={`text-body ${styles.pageTitle} ${isCollapsed ? styles.pageTitleClamped : ''} ${
            isCollapsed ? 'font-default' : 'font-active'
          } text-primary`}
        >
          {title}
        </p>
      )}
      <PageOptions
        url={url}
        title={title}
        highlights={highlights}
        menuEnabled={menuEnabled}
        hint
        onRename={() => setRenaming(true)}
      />
    </>
  );
};

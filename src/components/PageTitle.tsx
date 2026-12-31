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
  inSearch?: boolean; // Among search results, where weight marks what matched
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
  inSearch,
}) => {
  const [renaming, setRenaming] = useState(false);
  const setPageTitle = useDrawerStore((s) => s.setPageTitle);
  // The open page is marked by weight alone. Not while exporting, when rows are checked instead
  const active = !isCollapsed && menuEnabled && !inSearch;

  return (
    <>
      {renaming ? (
        <RenameField
          title={title}
          size="body"
          active={active}
          onDone={(next) => {
            setRenaming(false);
            if (next !== null) void setPageTitle(url, next);
          }}
        />
      ) : (
        <p
          data-page-title
          data-hit="title"
          className={`text-body ${active ? 'font-active' : 'font-default'} ${styles.pageTitle} ${
            isCollapsed ? styles.pageTitleClamped : ''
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

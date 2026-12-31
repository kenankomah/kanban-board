"use client";
import {
  EMPTY_BOARD_FILTER,
  hasActiveFilter,
  type BoardFilter,
  type TaskPriorityFilter,
} from "./boardFilter";
import type { Board } from "./model";

export function BoardFilterBar({
  board,
  filter,
  onChange,
  matchedCount,
  totalCount,
  highlightedCount,
  onClearHighlights,
  onClose,
}: {
  board: Board;
  filter: BoardFilter;
  onChange: (next: BoardFilter) => void;
  matchedCount: number;
  totalCount: number;
  highlightedCount: number;
  onClearHighlights: () => void;
  onClose: () => void;
}) {
  const active = hasActiveFilter(filter);

  return (
    <section
      className="board-filter-bar mx-0 mt-0 mb-4.5 flex flex-wrap items-center justify-between gap-2.5 rounded-panel border border-solid border-line bg-surface px-3.5 py-2.5"
      aria-label="Board filters and highlights"
    >
      <div className="flex flex-wrap items-center gap-2">
        <label className="sr-only" htmlFor="board-filter-query">
          Filter tasks
        </label>
        <input
          id="board-filter-query"
          type="search"
          className="filter-field min-w-[210px] text-[0.9rem]"
          placeholder="Filter by title, key, or keyword…"
          value={filter.query}
          onChange={(e) => onChange({ ...filter, query: e.target.value })}
        />

        <label className="sr-only" htmlFor="board-filter-column">
          Filter by column
        </label>
        <select
          id="board-filter-column"
          className="filter-field text-[0.88rem]"
          aria-label="Filter by column"
          value={filter.columnId}
          onChange={(e) => onChange({ ...filter, columnId: e.target.value })}
        >
          <option value="">All columns</option>
          {board.columns.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>

        <label className="sr-only" htmlFor="board-filter-priority">
          Filter by priority
        </label>
        <select
          id="board-filter-priority"
          className="filter-field text-[0.88rem]"
          aria-label="Filter by priority"
          value={filter.priority}
          onChange={(e) =>
            onChange({
              ...filter,
              priority: e.target.value as TaskPriorityFilter,
            })
          }
        >
          <option value="">All priorities</option>
          <option value="urgent">Urgent</option>
          <option value="high">High</option>
          <option value="medium">Medium</option>
          <option value="low">Low</option>
        </select>

        <label className="filter-checkbox">
          <input
            type="checkbox"
            checked={filter.onlyBlocked}
            onChange={(e) =>
              onChange({ ...filter, onlyBlocked: e.target.checked })
            }
          />
          Blocked only
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        <span
          className="filter-count text-[0.86rem] text-muted"
          role="status"
          aria-live="polite"
        >
          {active
            ? `Showing ${matchedCount} of ${totalCount} ${totalCount === 1 ? "task" : "tasks"}`
            : `${totalCount} ${totalCount === 1 ? "task" : "tasks"}`}
        </span>

        {highlightedCount > 0 && (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-solid border-accent bg-paper px-2.5 py-1 text-[0.84rem]">
            {highlightedCount} highlighted
            <button
              type="button"
              className="link-btn"
              onClick={onClearHighlights}
            >
              Clear highlights
            </button>
          </span>
        )}

        {active && (
          <button
            type="button"
            className="secondary filter-btn"
            onClick={() => onChange(EMPTY_BOARD_FILTER)}
          >
            Clear filters
          </button>
        )}

        {!active && highlightedCount === 0 && (
          <button
            type="button"
            className="secondary filter-btn"
            onClick={onClose}
          >
            Hide filters
          </button>
        )}
      </div>
    </section>
  );
}

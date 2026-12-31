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
      className="board-filter-bar"
      aria-label="Board filters and highlights"
    >
      <div className="board-filter-controls">
        <label className="sr-only" htmlFor="board-filter-query">
          Filter tasks
        </label>
        <input
          id="board-filter-query"
          type="search"
          className="filter-input"
          placeholder="Filter by title, key, or keyword…"
          value={filter.query}
          onChange={(e) => onChange({ ...filter, query: e.target.value })}
        />

        <label className="sr-only" htmlFor="board-filter-column">
          Filter by column
        </label>
        <select
          id="board-filter-column"
          className="filter-select"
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
          className="filter-select"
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

      <div className="board-filter-meta">
        <span className="filter-count" role="status" aria-live="polite">
          {active
            ? `Showing ${matchedCount} of ${totalCount} ${totalCount === 1 ? "task" : "tasks"}`
            : `${totalCount} ${totalCount === 1 ? "task" : "tasks"}`}
        </span>

        {highlightedCount > 0 && (
          <span className="highlight-pill">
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

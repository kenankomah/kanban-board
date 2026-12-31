import {
  pageSize,
  previewSize,
  taskPage,
  lastPage,
  type Pages,
  type ShowPage,
} from "./useColumnPages";
import { memo, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import {
  DragDropContext,
  Droppable,
  Draggable,
  type DropResult,
  type SensorAPI,
  useKeyboardSensor,
  useMouseSensor,
  useTouchSensor,
} from "@hello-pangea/dnd";
import type { SprintProposalItemDto } from "../../shared/contracts";
import type { Task, Board } from "./model";
import { useWorkspace, useWorkspaceActions } from "./WorkspaceProvider";
import { type Open, taskElementId } from "./useBoardDialog";

import { TaskProgress } from "./TaskProgress";
const Card = memo(function Card({
  task,
  prefix,
  index,
  open,
  canWrite,
  dragDisabled,
  highlighted,
  previewHint,
}: {
  task: Task;
  prefix: string;
  index: number;
  open: Open;
  canWrite: boolean;
  dragDisabled: boolean;
  highlighted: boolean;
  previewHint?: string;
}) {
  return (
    <Draggable
      draggableId={task.id}
      index={index}
      isDragDisabled={!canWrite || dragDisabled}
      disableInteractiveElementBlocking
    >
      {(provided, { isDropAnimating }) => (
        <button
          id={taskElementId(task.id)}
          data-highlighted={highlighted ? "true" : undefined}
          className={[
            "card",
            isDropAnimating ? "dropping" : "",
            previewHint ? "border-dashed border-accent" : "",
          ]
            .filter(Boolean)
            .join(" ")}
          ref={provided.innerRef}
          {...provided.draggableProps}
          {...provided.dragHandleProps}
          onClick={() => open({ type: "view-task", id: task.id })}
        >
          <span className="max-w-full">{task.title}</span>
          {previewHint && (
            <span className="mt-0.5 inline-block max-w-full text-[0.76rem] text-accent">
              {previewHint}
            </span>
          )}
          <small>
            <TaskProgress task={task} compact />
            <span
              className="reference ml-auto text-[12px] max-md:hidden"
              aria-hidden="true"
            >
              {task.key ??
                `${prefix}-${task.id.replaceAll("-", "").slice(0, 5).toUpperCase()}`}
            </span>
          </small>
        </button>
      )}
    </Draggable>
  );
});

export const Columns = memo(function Columns({
  board,
  open,
  pages,
  showPage,
  visibleTaskIds = null,
  highlightedTaskIds,
  previewItems,
  onRejectPreviewItem,
}: {
  board: Board;
  pages: Pages;
  showPage: ShowPage;
  open: Open;
  visibleTaskIds?: ReadonlySet<string> | null;
  highlightedTaskIds?: ReadonlySet<string>;
  previewItems?: SprintProposalItemDto[];
  onRejectPreviewItem?: (itemId: string) => void;
}) {
  const { dispatch, setEditing } = useWorkspaceActions();
  const { canWrite } = useWorkspace();
  const [keyboardDrag, setKeyboardDrag] = useState(false);
  const focusTarget = useRef<string | null>(null);
  const sensors = useMemo(() => {
    function useBoardKeyboard(api: SensorAPI) {
      const keyboard = useMemo<SensorAPI>(
        () => ({
          ...api,
          tryGetLock(id, ...args) {
            const lock = api.tryGetLock(id, ...args);
            if (lock) {
              // The sensor measures the card before onBeforeCapture runs.
              focusTarget.current = taskElementId(id);
              flushSync(() => setKeyboardDrag(true));
            }
            return lock;
          },
        }),
        [api],
      );
      useKeyboardSensor(keyboard);
    }
    return [useMouseSensor, useTouchSensor, useBoardKeyboard];
  }, []);
  useLayoutEffect(() => {
    if (!focusTarget.current) return;
    const target = document.getElementById(focusTarget.current);
    focusTarget.current = null;
    target?.focus({ preventScroll: true });
    if (keyboardDrag) {
      target?.scrollIntoView({ block: "nearest", inline: "center" });
    } else {
      // On cancellation the drag library can still have the card fixed in place.
      const frame = requestAnimationFrame(() =>
        target?.scrollIntoView({ block: "nearest", inline: "nearest" }),
      );
      return () => cancelAnimationFrame(frame);
    }
  }, [pages, keyboardDrag]);

  const prefix = board.name
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => Array.from(word)[0])
    .join("")
    .toUpperCase();
  const isFiltered = visibleTaskIds !== null;
  const previewCreatesByColumn = useMemo(() => {
    const map = new Map<string, SprintProposalItemDto[]>();
    for (const item of previewItems ?? []) {
      if (item.kind === "create_task" && item.targetColumnId) {
        const list = map.get(item.targetColumnId) ?? [];
        list.push(item);
        map.set(item.targetColumnId, list);
      }
    }
    return map;
  }, [previewItems]);

  const previewHintByTaskId = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of previewItems ?? []) {
      if (!item.taskId) continue;
      if (item.kind === "move_task") {
        map.set(
          item.taskId,
          `Proposed move → ${item.after.columnName ?? item.targetColumnName ?? "column"}`,
        );
      } else if (item.kind === "update_priority") {
        map.set(
          item.taskId,
          `Proposed priority → ${item.after.priority ?? "high"}`,
        );
      }
    }
    return map;
  }, [previewItems]);

  const lanes = board.columns.map((column) => {
    const matchedTasks = visibleTaskIds
      ? column.tasks.filter((task) => visibleTaskIds.has(task.id))
      : column.tasks;
    const page = isFiltered
      ? -1
      : Math.min(pages[column.id] ?? 0, lastPage(column));
    const start = Math.max(page, 0) * pageSize;
    const size = lastPage(column) ? pageSize : previewSize;
    const visible =
      page === -1 ? matchedTasks : matchedTasks.slice(start, start + size);
    return { column, page, start, visible, matchedCount: matchedTasks.length };
  });
  function move({ source, destination, draggableId }: DropResult) {
    if (
      !destination ||
      (source.droppableId === destination.droppableId &&
        source.index === destination.index)
    )
      return;
    const lane = lanes.find((l) => l.column.id === destination.droppableId);
    if (!lane) return;
    const index = lane.start + destination.index;
    if (lane.page !== -1)
      showPage(
        lane.column.id,
        taskPage(
          index,
          lane.column.tasks.length +
            Number(source.droppableId !== destination.droppableId),
        ),
      );
    dispatch({
      type: "move",
      id: draggableId,
      to: destination.droppableId,
      index,
    });
  }
  return (
    <DragDropContext
      enableDefaultSensors={false}
      sensors={sensors}
      onBeforeCapture={() => setEditing(true)}
      onDragUpdate={({ mode, destination }) => {
        // The keyboard sensor can only move to visible targets.
        if (mode !== "SNAP" || !destination) return;
        const lane = document.getElementById(`lane-${destination.droppableId}`);
        const columns = lane?.parentElement;
        if (!lane || !columns) return;
        // Preserve vertical scrolling when moving through a long task list.
        const { left, width } = lane.getBoundingClientRect();
        columns.scrollBy({
          left:
            left -
            columns.getBoundingClientRect().left +
            (width - columns.clientWidth) / 2,
        });
      }}
      onDragEnd={(result) => {
        if (result.mode === "SNAP") {
          focusTarget.current = taskElementId(result.draggableId);
          setKeyboardDrag(false);
        }
        move(result);
        setEditing(false);
      }}
    >
      <div className={keyboardDrag ? "columns keyboard-drag" : "columns"}>
        {lanes.map(({ column, page, visible, matchedCount }) => (
          <section
            className="lane min-w-0 border-0 border-t-2 border-solid border-ink pb-3 md:max-w-155 md:pb-0"
            key={column.id}
            id={`lane-${column.id}`}
          >
            <div className="lane-heading flex items-center py-[5px] md:py-[9px]">
              <h2 className="mr-auto font-serif tracking-[-0.6px]">
                {column.name}{" "}
                <span className="align-middle font-mono text-[14px] leading-[normal] font-normal text-muted">
                  (
                  {isFiltered
                    ? `${matchedCount}/${column.tasks.length}`
                    : column.tasks.length}
                  )
                </span>
              </h2>
              {canWrite && (
                <>
                  <button
                    className="icon"
                    id={`edit-column-${column.id}`}
                    aria-label={`Edit column ${column.name}`}
                    title="Edit column"
                    onClick={() =>
                      open({ type: "edit-board", editColumnId: column.id })
                    }
                  >
                    <svg
                      width="17"
                      height="17"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M4 16 17 3a2 2 0 0 1 3 3L7 19l-5 2 2-5Z" />
                      <path d="m14 6 4 4" />
                    </svg>
                  </button>
                  <button
                    className="icon -mr-2.5"
                    data-add-task
                    aria-label={`Add task to ${column.name}`}
                    onClick={() =>
                      open({ type: "create-task", columnId: column.id })
                    }
                  >
                    +
                  </button>
                </>
              )}
            </div>
            {!isFiltered && lastPage(column) > 0 && (
              <select
                className="sticky top-0 z-1 mt-3"
                aria-label={column.name + " task range"}
                value={page}
                onChange={(e) => showPage(column.id, Number(e.target.value))}
              >
                {Array.from({ length: lastPage(column) + 1 }, (_, i) => (
                  <option key={i} value={i}>
                    Tasks {i * pageSize + 1}–
                    {Math.min((i + 1) * pageSize, column.tasks.length)}
                  </option>
                ))}
                <option value={-1}>Show all tasks</option>
              </select>
            )}
            <Droppable droppableId={column.id}>
              {(provided) => (
                <div
                  className="cards min-h-[54px] md:min-h-27"
                  ref={provided.innerRef}
                  {...provided.droppableProps}
                >
                  {visible.map((task, index) => (
                    <Card
                      key={task.id}
                      task={task}
                      prefix={prefix}
                      index={index}
                      open={open}
                      canWrite={canWrite}
                      dragDisabled={isFiltered}
                      highlighted={Boolean(highlightedTaskIds?.has(task.id))}
                      previewHint={previewHintByTaskId.get(task.id)}
                    />
                  ))}
                  {provided.placeholder}
                  {(previewCreatesByColumn.get(column.id) ?? []).map((item) => (
                    <div
                      key={item.itemId}
                      className="card card-preview cursor-default gap-1.5 border-2 border-dashed border-accent bg-paper"
                      data-preview-item={item.itemId}
                    >
                      <div className="flex w-full items-center justify-between text-[0.78rem]">
                        <span className="font-semibold tracking-[0.04em] text-accent uppercase">
                          Proposed
                        </span>
                        {onRejectPreviewItem && (
                          <button
                            type="button"
                            className="link-btn min-h-auto p-0 text-[0.78rem]"
                            aria-label={`Reject proposed task ${item.after.title ?? item.itemId}`}
                            onClick={() => onRejectPreviewItem(item.itemId)}
                          >
                            Reject
                          </button>
                        )}
                      </div>
                      <span className="max-w-full">
                        {item.after.title ?? item.summary}
                      </span>
                      <small>
                        <span>{item.after.priority ?? "medium"} priority</span>
                        {item.dependsOnRefs.length > 0 && (
                          <span>deps: {item.dependsOnRefs.join(", ")}</span>
                        )}
                      </small>
                    </div>
                  ))}
                </div>
              )}
            </Droppable>
            {!isFiltered &&
              !lastPage(column) &&
              column.tasks.length > previewSize && (
                <button
                  className="more block px-0 py-1 text-[14px] font-medium text-muted hover:text-accent hover:underline"
                  id={`more-${column.id}`}
                  aria-expanded={page === -1}
                  onClick={(event) => {
                    focusTarget.current =
                      page === -1
                        ? event.currentTarget.id
                        : taskElementId(column.tasks[previewSize].id);
                    showPage(column.id, page === -1 ? 0 : -1);
                  }}
                >
                  {page === -1
                    ? "Show fewer ↑"
                    : `Show ${column.tasks.length - previewSize} more ↓`}
                </button>
              )}
          </section>
        ))}
      </div>
    </DragDropContext>
  );
});

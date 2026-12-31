import {
  deriveKeyPrefix,
  isValidKeyPrefix,
  MAX_BOARD_KEY_PREFIX_LENGTH,
  normalizeKeyPrefix,
  resolveUniqueKeyPrefix,
} from "../../shared/contracts";
import { columnKey, duplicateColumnIndex } from "./model";
import { useDraftGuard } from "./Dialog";
import type { Complete } from "./useBoardDialog";
import {
  useRef,
  useEffect,
  useLayoutEffect,
  useState,
  type FormEvent,
} from "react";
import { type Board, type Task, type Subtask, type Column } from "./model";
import { useWorkspace, useWorkspaceActions } from "./WorkspaceProvider";

type Row = { id: string; title: string };
function Rows({
  focusId,
  duplicate,
  label,
  rows,
  add,
  update,
  remove,
}: {
  focusId?: string;
  duplicate?: number;
  label: string;
  rows: Row[];
  add: () => void;
  update: (id: string, value: string) => void;
  remove: (id: string) => void;
}) {
  const fields = useRef<HTMLFieldSetElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const target = useRef<HTMLInputElement>(null);
  useEffect(() => {
    target.current?.focus();
    target.current?.select();
  }, [focusId]);
  function removeRow(index: number) {
    const inputs = fields.current!.querySelectorAll("input");
    const target = inputs[index + 1] ?? inputs[index - 1] ?? addButton.current;
    remove(rows[index].id);
    target?.focus();
  }
  return (
    <fieldset ref={fields}>
      <legend>{label}s</legend>
      {rows.map(({ id, title }, index) => (
        <div className="row" key={id}>
          <input
            ref={id === focusId ? target : undefined}
            aria-invalid={index === duplicate || undefined}
            aria-describedby={index === duplicate ? "column-error" : undefined}
            aria-label={label + " " + (index + 1)}
            required
            pattern=".*\S.*"
            title="Enter at least one non-space character"
            value={title}
            onChange={(e) => update(id, e.target.value)}
          />
          <button
            type="button"
            className="icon"
            aria-label={"Remove " + label + " " + (index + 1)}
            onClick={() => removeRow(index)}
          >
            ×
          </button>
        </div>
      ))}
      {duplicate !== undefined && duplicate >= 0 && (
        <p id="column-error" className="text-field-error" role="alert">
          Choose a different name for column {duplicate + 1}. Column names must
          be unique.
        </p>
      )}
      <button ref={addButton} type="button" className="secondary" onClick={add}>
        + Add {label}
      </button>
    </fieldset>
  );
}

export function BoardForm({
  board,
  addColumn,
  editColumnId,
  close,
}: {
  board?: Board;
  addColumn?: boolean;
  editColumnId?: string;
  close: () => void;
}) {
  const { dispatch } = useWorkspaceActions();
  const { boards } = useWorkspace();
  const [name, setName] = useState(board?.name ?? "");
  const [customPrefix, setCustomPrefix] = useState("");
  const [initialColumns] = useState<Row[]>(() => {
    const rows =
      board?.columns.map(({ id, name }) => ({ id, title: name })) ?? [];
    if (!board || addColumn) rows.push({ id: crypto.randomUUID(), title: "" });
    return rows;
  });
  const [columns, setColumns] = useState(initialColumns);
  const existingPrefixes = new Set(
    boards
      .filter((b) => b.id !== board?.id)
      .map((b) => normalizeKeyPrefix(b.keyPrefix ?? deriveKeyPrefix(b.name))),
  );
  const normalizedCustomPrefix = customPrefix.trim()
    ? normalizeKeyPrefix(customPrefix)
    : "";
  const suggestedPrefix =
    !board && name.trim()
      ? resolveUniqueKeyPrefix(deriveKeyPrefix(name), existingPrefixes)
      : "";
  let prefixError = "";
  if (!board && normalizedCustomPrefix) {
    if (!isValidKeyPrefix(normalizedCustomPrefix)) {
      prefixError = `Use 1–${MAX_BOARD_KEY_PREFIX_LENGTH} letters or numbers (A–Z, 0–9).`;
    } else if (existingPrefixes.has(normalizedCustomPrefix)) {
      prefixError = `Prefix "${normalizedCustomPrefix}" is already used in this workspace.`;
    }
  }
  useDraftGuard(
    name !== (board?.name ?? "") ||
      (!board && customPrefix !== "") ||
      columns.length !== initialColumns.length ||
      columns.some(
        (row, i) =>
          row.id !== initialColumns[i].id ||
          row.title !== initialColumns[i].title,
      ),
  );
  const duplicate = duplicateColumnIndex(columns.map((row) => row.title));
  const saveButton = useRef<HTMLButtonElement>(null);
  const returning = useRef(false);
  const [confirm, setConfirm] = useState(false);
  const back = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (confirm) back.current?.focus();
    else if (returning.current) {
      saveButton.current?.focus();
      returning.current = false;
    }
  }, [confirm]);
  const removed =
    board?.columns
      .filter((c) => !columns.some((row) => row.id === c.id))
      .reduce((sum, c) => sum + c.tasks.length, 0) ?? 0;
  function save(e: FormEvent) {
    e.preventDefault();
    if (duplicate !== -1 || prefixError) return;
    if (removed && !confirm) {
      setConfirm(true);
      return;
    }
    dispatch({
      type: "saveBoard",
      board: {
        id: board?.id ?? crypto.randomUUID(),
        name: name.trim(),
        ...(!board && normalizedCustomPrefix
          ? { keyPrefix: normalizedCustomPrefix }
          : {}),
        columns: columns.map(({ id, title }) => ({ id, name: title.trim() })),
      },
    });
    close();
  }
  if (confirm)
    return (
      <form key="confirm" onSubmit={save}>
        <p role="alert">
          Removing these columns will permanently delete {removed} task(s) and
          their subtasks.
        </p>
        <button
          type="button"
          className="secondary"
          ref={back}
          onClick={() => {
            returning.current = true;
            setConfirm(false);
          }}
        >
          Go back
        </button>
        <button className="danger">Delete tasks and save</button>
      </form>
    );
  const activePrefixPreview = normalizedCustomPrefix || suggestedPrefix;
  const currentBoardPrefix = board
    ? (board.keyPrefix ?? deriveKeyPrefix(board.name))
    : "";
  return (
    <form onSubmit={save}>
      <label>
        Board name
        <input
          required
          pattern=".*\S.*"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Web design"
        />
      </label>
      {!board ? (
        <label>
          Task key prefix (optional)
          <input
            maxLength={MAX_BOARD_KEY_PREFIX_LENGTH}
            aria-invalid={prefixError ? true : undefined}
            aria-describedby={prefixError ? "prefix-error" : "prefix-hint"}
            value={customPrefix}
            onChange={(e) => setCustomPrefix(e.target.value.toUpperCase())}
            placeholder={suggestedPrefix || "e.g. PL"}
          />
          {prefixError ? (
            <p id="prefix-error" className="text-field-error" role="alert">
              {prefixError}
            </p>
          ) : (
            <small id="prefix-hint" className="block text-[0.8rem] text-muted">
              {activePrefixPreview
                ? normalizedCustomPrefix
                  ? `Tasks will be keyed as ${normalizedCustomPrefix}-1, ${normalizedCustomPrefix}-2, …`
                  : `Leave blank to auto-assign ${suggestedPrefix} (tasks: ${suggestedPrefix}-1, …)`
                : "Unique per workspace (letters and numbers, max 12 chars)."}
            </small>
          )}
        </label>
      ) : (
        <p className="m-0 text-[0.82rem] text-muted">
          Task key prefix: <code>{currentBoardPrefix}</code> — existing task
          keys are preserved when renaming this board.
        </p>
      )}
      <Rows
        label="Column"
        focusId={addColumn ? initialColumns.at(-1)?.id : editColumnId}
        duplicate={duplicate}
        rows={columns}
        add={() =>
          setColumns([...columns, { id: crypto.randomUUID(), title: "" }])
        }
        update={(id, title) =>
          setColumns(columns.map((c) => (c.id === id ? { ...c, title } : c)))
        }
        remove={(id) => setColumns(columns.filter((c) => c.id !== id))}
      />
      <button
        className="primary"
        ref={saveButton}
        disabled={duplicate !== -1 || Boolean(prefixError)}
      >
        {board ? "Save changes" : "Create board"}
      </button>
    </form>
  );
}

export function Status({
  columns,
  value,
  change,
}: {
  columns: Column[];
  value: string;
  change: (id: string) => void;
}) {
  const names = columns.map((c) => columnKey(c.name));
  return (
    <label>
      Status
      <select value={value} onChange={(e) => change(e.target.value)}>
        {columns.map((c, i) => (
          <option key={c.id} value={c.id}>
            {c.name}
            {names.indexOf(names[i]) !== names.lastIndexOf(names[i])
              ? " (column " + (i + 1) + ")"
              : ""}
          </option>
        ))}
      </select>
    </label>
  );
}

export function TaskForm({
  board,
  task,
  column,
  complete,
}: {
  board: Board;
  task?: Task;
  column: Column;
  complete: Complete;
}) {
  const { dispatch } = useWorkspaceActions();
  const [title, setTitle] = useState(task?.title ?? "");
  const [description, setDescription] = useState(task?.description ?? "");
  const [subtasks, setSubtasks] = useState<Subtask[]>(task?.subtasks ?? []);
  const [to, setTo] = useState(column.id);
  const original = task?.subtasks ?? [];
  useDraftGuard(
    title !== (task?.title ?? "") ||
      description !== (task?.description ?? "") ||
      to !== column.id ||
      subtasks.length !== original.length ||
      subtasks.some(
        (s, i) => s.id !== original[i].id || s.title !== original[i].title,
      ),
  );
  function save(e: FormEvent) {
    e.preventDefault();
    const id = task?.id ?? crypto.randomUUID();
    dispatch({
      type: "saveTask",
      to,
      task: {
        id,
        title: title.trim(),
        description: description.trim(),
        subtasks: subtasks.map((s) => ({ ...s, title: s.title.trim() })),
      },
    });
    complete(task ? "Task updated" : "Task created", id);
  }
  return (
    <form onSubmit={save}>
      <label>
        Title
        <input
          required
          pattern=".*\S.*"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="e.g. Take coffee break"
        />
      </label>
      <label>
        Description (optional)
        <textarea
          rows={4}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </label>
      <Rows
        label="Subtask"
        rows={subtasks}
        add={() =>
          setSubtasks([
            ...subtasks,
            { id: crypto.randomUUID(), title: "", isCompleted: false },
          ])
        }
        update={(id, title) =>
          setSubtasks(subtasks.map((s) => (s.id === id ? { ...s, title } : s)))
        }
        remove={(id) => setSubtasks(subtasks.filter((s) => s.id !== id))}
      />
      <Status columns={board.columns} value={to} change={setTo} />
      <button className="primary">
        {task ? "Save changes" : "Create task"}
      </button>
    </form>
  );
}

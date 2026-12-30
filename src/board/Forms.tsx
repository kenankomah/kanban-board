import { useState, type FormEvent } from "react";
import { type Board, type Task, type Subtask, type Column } from "./model";
import { useWorkspace } from "./WorkspaceProvider";

type Row = { id: string; title: string };
function Rows({
  label,
  rows,
  add,
  update,
  remove,
}: {
  label: string;
  rows: Row[];
  add: () => void;
  update: (id: string, value: string) => void;
  remove: (id: string) => void;
}) {
  return (
    <fieldset>
      <legend>{label}s</legend>
      {rows.map(({ id, title }, index) => (
        <div className="row" key={id}>
          <input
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
            onClick={() => remove(id)}
          >
            ×
          </button>
        </div>
      ))}
      <button type="button" className="secondary" onClick={add}>
        + Add {label}
      </button>
    </fieldset>
  );
}

export function BoardForm({
  board,
  close,
}: {
  board?: Board;
  close: () => void;
}) {
  const { dispatch } = useWorkspace();
  const [name, setName] = useState(board?.name ?? "");
  const [columns, setColumns] = useState<Row[]>(
    () =>
      board?.columns.map(({ id, name }) => ({ id, title: name })) ?? [
        { id: crypto.randomUUID(), title: "" },
      ],
  );
  const [confirm, setConfirm] = useState(false);
  const removed =
    board?.columns
      .filter((c) => !columns.some((row) => row.id === c.id))
      .reduce((sum, c) => sum + c.tasks.length, 0) ?? 0;
  function save(e: FormEvent) {
    e.preventDefault();
    if (removed && !confirm) {
      setConfirm(true);
      return;
    }
    dispatch({
      type: "saveBoard",
      board: {
        id: board?.id ?? crypto.randomUUID(),
        name: name.trim(),
        columns: columns.map(({ id, title }) => ({ id, name: title.trim() })),
      },
    });
    close();
  }
  if (confirm)
    return (
      <form onSubmit={save}>
        <p role="alert">
          Removing these columns will permanently delete {removed} task(s) and
          their subtasks.
        </p>
        <button
          type="button"
          className="secondary"
          onClick={() => setConfirm(false)}
        >
          Go back
        </button>
        <button className="danger">Delete tasks and save</button>
      </form>
    );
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
      <Rows
        label="Column"
        rows={columns}
        add={() =>
          setColumns([...columns, { id: crypto.randomUUID(), title: "" }])
        }
        update={(id, title) =>
          setColumns(columns.map((c) => (c.id === id ? { ...c, title } : c)))
        }
        remove={(id) => setColumns(columns.filter((c) => c.id !== id))}
      />
      <button className="primary">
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
  return (
    <label>
      Status
      <select value={value} onChange={(e) => change(e.target.value)}>
        {columns.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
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
  close,
}: {
  board: Board;
  task?: Task;
  column: Column;
  close: () => void;
}) {
  const { dispatch } = useWorkspace();
  const [title, setTitle] = useState(task?.title ?? "");
  const [description, setDescription] = useState(task?.description ?? "");
  const [subtasks, setSubtasks] = useState<Subtask[]>(task?.subtasks ?? []);
  const [to, setTo] = useState(column.id);
  function save(e: FormEvent) {
    e.preventDefault();
    dispatch({
      type: "saveTask",
      to,
      task: {
        id: task?.id ?? crypto.randomUUID(),
        title: title.trim(),
        description: description.trim(),
        subtasks: subtasks.map((s) => ({ ...s, title: s.title.trim() })),
      },
    });
    close();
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

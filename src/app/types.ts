export interface ProjectsType {
  boards: BoardType[];
}

export interface BoardType {
  name: string;
  columns: ColumnType[];
}

export interface ColumnType {
  name: string;
  tasks: TaskType[];
}

export interface TaskType {
  title: string;
  description: string;
  status: string;
  subtasks: SubtaskType[];
}

export interface SubtaskType {
  title: string;
  isCompleted: boolean;
}

export interface ButtonProps {
  onClick: () => void;
  label: string;
  bgColor: string;
  labelColor: string;
  bgColorHover?: string;
}

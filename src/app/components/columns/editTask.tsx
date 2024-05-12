import { useState } from "react";
import { TaskType } from "../../types";

export default function EditTask({
  task,
  index,
}: {
  task: TaskType;
  index: number;
}) {
  const [inputValue, setInputValue] = useState(task.title);

  return (
    <div className="bg-menuBackground w-[190px] rounded-[5px] text-greyText">
      <input
        type="text"
        className="cursor-pointer rounded-t-[5px] p-2 pl-3 hover:bg-[#e0e0f3] hover:font-medium"
        placeholder="Edit Task"
        value={inputValue}
        onChange={(event) => setInputValue(event.target.value)}
      />
    </div>
  );
}

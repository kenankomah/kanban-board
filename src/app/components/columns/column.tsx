import React from "react";
import Task from "./task";

function Column({ column }) {
  return (
    <div className="mx-3">
      <p className="font-bold">{`${column.name} (${column.tasks.length})`}</p>
      <div>
        {column.tasks.map((task) => {
          return <Task key={task.title} task={task} />;
        })}
      </div>
    </div>
  );
}

export default Column;

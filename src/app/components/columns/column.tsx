import React from "react";
import Task from "./task";

function Column({ column, index }) {
  //  const columnColor = index % 2 === 0 ? "bg-[#f7f8fa]" : "bg-white";
  const columnColorArray = [
    "bg-[#49c4e5]",
    "bg-[#6471f2]",
    "bg-[#67e2ae]",
    "bg-[#ffa500]",
  ];

  const columnColor = columnColorArray[index % columnColorArray.length];
  return (
    <div className="mx-3">
      <div className="flex items-center">
        <div className={`${columnColor} mr-3 h-4 w-4 rounded-full`}></div>
        <p className="text-greyText font-medium uppercase">{`${column.name} (${column.tasks.length})`}</p>
      </div>
      <div>
        {column.tasks.map((task) => {
          return <Task key={task.title} task={task} />;
        })}
      </div>
    </div>
  );
}

export default Column;

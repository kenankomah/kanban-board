import React from "react";
import Task from "./task";
import { ColumnType } from "../../types";

function Column({ column, index }: { column: ColumnType; index: number }) {
  const columnColorArray = [
    "bg-[#49c4e5]",
    "bg-[#6471f2]",
    "bg-[#67e2ae]",
    "bg-[#ffa500]",
  ];

  const columnColor = columnColorArray[index % columnColorArray.length];
  return (
    <div className="mx-3 w-[280px] ">
      <div className="flex items-center">
        <div
          className={`${columnColor} mr-3 h-[15px] w-[15px] rounded-full`}
        ></div>
        <p className="text-[15px] font-medium uppercase text-greyText">{`${column.name} (${column.tasks.length})`}</p>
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

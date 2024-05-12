import React from "react";

export default function KebabMenuList() {
  return (
    <div className="bg-menuBackground w-[190px] rounded-[5px] text-greyText">
      <p className="cursor-pointer rounded-t-[5px] p-2 pl-3 hover:bg-[#e0e0f3] hover:font-medium">
        Edit Task
      </p>
      <p className="text-delete cursor-pointer rounded-b-[5px] p-2 pl-3 hover:bg-[#e0e0f3] hover:font-medium">
        Delete Task
      </p>
    </div>
  );
}

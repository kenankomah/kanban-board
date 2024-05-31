import { ButtonProps } from "../types";

function CustomButton({
  onClick,
  label,
  bgColor,
  labelColor,
  bgColorHover,
}: ButtonProps) {
  return (
    <button
      className={`mb-5 mt-3 h-10 w-full rounded-full ${bgColor} ${labelColor} hover:${bgColorHover}`}
      onClick={onClick}
    >
      {label}
    </button>
  );
}

export default CustomButton;

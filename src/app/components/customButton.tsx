//use interfaces to define the props that a component should receive
interface ButtonProps {
  onClick: () => void;
  label: string;
}

//use the CustomButton component in other components
function CustomButton({ onClick, label }: ButtonProps) {
  return (
    <button
      className="mt-8 h-10 w-full rounded-full bg-mainPurple text-white hover:bg-mainPurpleHover"
      onClick={onClick}
    >
      {label}
    </button>
  );
}

export default CustomButton;

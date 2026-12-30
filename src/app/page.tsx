import BoardView from "../board/BoardView";

export const dynamic = "force-dynamic";

export default function Home() {
  const apiUrl =
    process.env["KANBAN_API_URL"]?.trim() ||
    process.env["NEXT_PUBLIC_API_URL"]?.trim() ||
    undefined;
  return <BoardView apiUrl={apiUrl} />;
}

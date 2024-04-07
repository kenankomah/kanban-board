"use client";

import Header from "./components/header/header";
import Sidebar from "./components/sidebar/sidebar";
import Columns from "./components/columns/columns";

export default function Home() {
  return (
    <main className="flex h-screen">
      <Sidebar />
      <div className="flex-grow">
        <Header />
        <Columns />
      </div>
    </main>
  );
}

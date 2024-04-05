"use client";
import Image from "next/image";
import Header from "./components/header";
import Sidebar from "./components/sidebar";
import Columns from "./components/columns";

export default function Home() {
  return (
    <main className="] flex h-screen">
      <Sidebar />
      <div className="flex-grow">
        <Header />
        <Columns />
      </div>
    </main>
  );
}

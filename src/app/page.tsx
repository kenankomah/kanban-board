"use client";
import Image from "next/image";
import Header from "./components/header";
import Sidebar from "./components/sidebar";

export default function Home() {
  return (
    <main className="">
      <Header />
      <Sidebar />
    </main>
  );
}

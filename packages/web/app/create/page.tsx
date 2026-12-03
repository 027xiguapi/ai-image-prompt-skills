import { Suspense } from "react";
import { CreateView } from "@/components/create/CreateView";

export default async function Page({ searchParams }: { searchParams: Promise<{ prompt?: string }> }) {
  const sp = await searchParams;
  return (
    <Suspense fallback={<section className="page">载入创作台…</section>}>
      <CreateView initialPrompt={sp.prompt ?? ""} />
    </Suspense>
  );
}

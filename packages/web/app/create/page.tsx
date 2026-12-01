import { Suspense } from "react";
import { CreateView } from "@/components/create/CreateView";

export default function Page() {
  return (
    <Suspense fallback={<section className="page">载入创作台…</section>}>
      <CreateView />
    </Suspense>
  );
}

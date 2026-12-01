import { ToolsView } from "@/components/tools/ToolsView";

export default async function Page({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const sp = await searchParams;
  return <ToolsView id={sp.id ?? null} />;
}

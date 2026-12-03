import { ToolsView } from "@/components/tools/ToolsView";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ id?: string; ids?: string; task?: string }>;
}) {
  const sp = await searchParams;
  return <ToolsView id={sp.id ?? null} ids={sp.ids ?? null} task={sp.task ?? null} />;
}

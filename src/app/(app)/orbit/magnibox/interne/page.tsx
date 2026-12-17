import { MagniboxInternalContent } from "@/components/magnibox-internal-workspace";
import { ProgressiveModuleBoundary } from "@/components/progressive-module-boundary";

/** Compatibility URL for the internal area of the single Magnibox workspace. */
async function MagniboxInternalPageWorkspace({ searchParams }: { searchParams?: Promise<{ q?: string | string[] }> }) {
  const params = searchParams ? await searchParams : {};
  const searchQuery = Array.isArray(params.q) ? (params.q[0] || "") : (params.q || "");
  return <MagniboxInternalContent searchQuery={searchQuery} />;
}


export default function MagniboxInternalPagePage(props: any) { return <ProgressiveModuleBoundary title="Orbit Magnibox Interne" description="Chargement progressif de cette vue."><MagniboxInternalPageWorkspace {...props} /></ProgressiveModuleBoundary>; }

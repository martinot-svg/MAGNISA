import { Suspense } from "react";
import { assertPermission, hasPermission, requirePermission } from "@/lib/permissions";
import { ProgressiveModuleBoundary } from "@/components/progressive-module-boundary";
import { CriticalPanelSkeleton, ProjectComposerPanel, ProjectsListPanel } from "@/components/critical-progressive-panels";
import { revalidatePath } from "next/cache";
import { requireOrganization } from "@/lib/current-org";

async function createProject(fd:FormData){"use server";const ctx=await requireOrganization();await assertPermission(ctx,"projects.manage");const {supabase,organizationId,user}=ctx;const name=String(fd.get("name")||"").trim();if(name.length<2)throw new Error("Nom de projet invalide.");const customer=String(fd.get("customer_id")||"")||null;const {error}=await supabase.from("projects").insert({organization_id:organizationId,customer_id:customer,name,reference:String(fd.get("reference")||"")||null,status:"planned",start_date:String(fd.get("start_date")||"")||null,end_date:String(fd.get("end_date")||"")||null,target_margin_pct:fd.get("target_margin_pct")?Number(fd.get("target_margin_pct")):null,notes:String(fd.get("notes")||"")||null});if(error)throw new Error(error.message);await supabase.from("audit_logs").insert({organization_id:organizationId,actor_user_id:user.id,action:"project.created",entity_type:"project",new_values:{name}});revalidatePath("/projets")}

async function ProjectsWorkspace() {
  const ctx = await requireOrganization();
  await requirePermission(ctx, "sales.view");
  const canManageProjects = await hasPermission(ctx, "projects.manage");
  return (
    <>
      <div className="pageHead">
        <div><p className="eyebrow">Ventes & rentabilité</p><h1>Projets & missions</h1><p>Relie un client, les ventes et les coûts directs pour analyser la rentabilité d'une mission.</p></div>
        {canManageProjects && <div className="actions"><Suspense fallback={<span className="button" aria-disabled="true">Préparation du formulaire…</span>}><ProjectComposerPanel ctx={ctx} action={createProject} /></Suspense></div>}
      </div>
      <Suspense fallback={<CriticalPanelSkeleton title="Liste des projets" />}>
        <ProjectsListPanel ctx={ctx} />
      </Suspense>
    </>
  );
}

export default function ProjectsPage(props: any) {
  return <ProgressiveModuleBoundary title="Projets" description="Chargement progressif de l’espace Projets."><ProjectsWorkspace {...props} /></ProgressiveModuleBoundary>;
}

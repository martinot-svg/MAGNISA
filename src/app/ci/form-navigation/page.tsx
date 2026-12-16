import { notFound } from "next/navigation";
import { FormNavigationCiFixture } from "@/components/form-navigation-ci-fixture";

export default function FormNavigationCiPage() {
  if (process.env.TREASURY_CI_UI_FIXTURE !== "true") notFound();
  return <FormNavigationCiFixture />;
}

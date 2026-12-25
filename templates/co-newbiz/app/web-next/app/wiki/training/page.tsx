import { redirect } from "next/navigation";

// /wiki/training — canonical entry redirects to the Korean master locale's
// training index. The admin console links directly to the locale-specific
// setup/guidelines routes.
export default function TrainingWikiIndexRedirect() {
  redirect("/wiki/training/ko/readme");
}

import { redirect } from "next/navigation";
import { worldCupEvent } from "@/lib/event-lifecycle";

export default function WorldCupCreateTeamPage() {
  redirect(worldCupEvent.publicHref);
}

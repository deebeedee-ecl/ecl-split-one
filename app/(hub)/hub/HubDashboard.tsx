import { HubShell } from "./_components/HubShell";
import { HubDashboardSplitTwo } from "./_components/HubDashboardSplitTwo";

export default function HubDashboard() {
  return (
    <HubShell
      active="dashboard"
      eyebrow="Split II"
      title="Split II: Champions"
      description="BallBreakers won ECL Split II. Review the complete bracket, results and player stats."
      hideHeader
      theme="blue"
    >
      <HubDashboardSplitTwo />
    </HubShell>
  );
}

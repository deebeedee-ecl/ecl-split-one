import { HubShell } from "./_components/HubShell";
import { HubSplitTwoRegistration } from "./_components/HubSplitTwoRegistration";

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
      <HubSplitTwoRegistration />
    </HubShell>
  );
}

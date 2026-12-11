import { HubRouteLoading } from "../_components/HubRouteLoading";

export default function ChampionsLoading() {
  return (
    <HubRouteLoading
      eyebrow="Champion Analytics"
      title="Loading champion stats"
      description="Aggregating the latest accepted inhouse champion records."
    />
  );
}

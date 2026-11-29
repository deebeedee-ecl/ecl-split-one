import GameFinderPageContent from "./GameFinderPageContent";

export default function AdminGameFinderPage() {
  return <GameFinderPageContent searchEndpoint="/api/admin/game-finder/search" />;
}

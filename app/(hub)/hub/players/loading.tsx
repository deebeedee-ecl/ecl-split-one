import { HubShell } from "../_components/HubShell";
import styles from "./PlayerDirectory.module.css";

export default function PlayersLoading() {
  return (
    <HubShell
      active="players"
      eyebrow="Player Directory"
      title="Players"
      description="Loading the selected ECL player view."
      hideHeader
    >
      <section aria-busy="true" aria-live="polite" className={styles.directory}>
        <p className="sr-only" role="status">Loading players</p>
        <div aria-hidden="true" className="motion-safe:animate-pulse motion-reduce:animate-none">
          <div className={styles.heading}>
            <div className="h-3 w-32 rounded-sm bg-[#36D7FF]/25" />
            <div className="h-9 w-40 max-w-full rounded-sm bg-white/15 lg:h-11" />
            <div className="h-3 w-[36rem] max-w-full self-center rounded-sm bg-white/10 my-1" />
          </div>
          <div className={styles.panel}>
            <div className={styles.filters}>
              <div className={styles.search}><span className="h-3 w-2/5 rounded-sm bg-white/10" /></div>
              <div className={styles.roleFilter}><span className="h-3 w-12 rounded-sm bg-white/10" /></div>
              <div className={styles.checkFilter} data-filter="primary">
                <span className="size-4 shrink-0 rounded-sm bg-white/10" />
                <span className="h-3 w-16 max-w-full rounded-sm bg-white/10" />
              </div>
              <div className={styles.checkFilter} data-filter="played">
                <span className="size-4 shrink-0 rounded-sm bg-white/10" />
                <span className="h-3 w-28 max-w-full rounded-sm bg-white/10" />
              </div>
              <span className={`${styles.clearFilters} invisible`}>Clear filters</span>
            </div>
            <div className={styles.results}>
              <div className={styles.mobileSort}>
                <div className={styles.sortSelect}><span className="h-3 w-20 rounded-sm bg-white/10" /></div>
                <div className={styles.sortDirection}><span className="size-4 rounded-sm bg-white/10" /></div>
                <span className={styles.mobileRoleKey}><span className="inline-block h-2 w-24 rounded-sm bg-white/10" /></span>
              </div>
              <div className={styles.columns}>
                {["Player", "Roles", "ECL rank", "Games", "Solo/Duo", "Flex"].map(label => (
                  <span key={label} className="h-2 w-12 max-w-full rounded-sm bg-white/15" />
                ))}
              </div>
              <ul className={styles.list}>
                {[0, 1, 2, 3, 4, 5].map((row) => (
                  <li key={row} className={styles.row}>
                    <div className={styles.identity}>
                      <span className="size-9 shrink-0 rounded-md bg-white/10" />
                      <div className="min-w-0 space-y-1.5">
                        <div className="h-3 w-20 max-w-full rounded-sm bg-white/15" />
                        <div className="h-2 w-24 max-w-full rounded-sm bg-white/10" />
                      </div>
                    </div>
                    <div className={styles.roles}>
                      <span className="h-3 w-14 rounded-sm bg-white/10" />
                      <span className="h-3 w-16 rounded-sm bg-white/10" />
                    </div>
                    <span className={styles.ecl}><span className="inline-block h-4 w-12 rounded-sm bg-white/15" /></span>
                    <span className={styles.toggle}><span className="h-3 w-14 rounded-sm bg-white/10" /></span>
                    <div className={styles.moreStats}>
                      {["Games", "Solo/Duo", "Flex"].map(label => (
                        <span key={label} className="h-4 w-12 rounded-sm bg-white/10" />
                      ))}
                    </div>
                    <span className={styles.arrow} />
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </section>
    </HubShell>
  );
}

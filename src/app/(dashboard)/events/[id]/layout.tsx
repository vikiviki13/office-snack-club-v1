import { requireOrgContext } from "@/lib/auth";
import { getEvent } from "@/features/events/queries";
import { EventStatusBadge, DemoBadge } from "@/components/shared/badges";
import { EventTabs } from "@/features/events/event-tabs";
import { formatDate, formatTime } from "@/lib/utils/format";

export default async function EventLayout({ children, params }: { children: React.ReactNode; params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { isManager, active } = await requireOrgContext();
  const e = await getEvent(id);
  const tz = active.organizations.timezone;
  return (
    <>
      <div className="mb-4">
        <p className="text-xs font-semibold text-muted-foreground">{e.code}</p>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-extrabold sm:text-3xl">{e.dish_name}</h1>
          <EventStatusBadge status={e.status} />
          {e.is_demo ? <DemoBadge /> : null}
        </div>
        <p className="mt-1 text-sm text-muted-foreground">{e.title} · {formatDate(e.event_date, tz)} · serving {formatTime(e.serving_time, tz)}</p>
      </div>
      {isManager ? <EventTabs id={id} /> : null}
      {children}
    </>
  );
}

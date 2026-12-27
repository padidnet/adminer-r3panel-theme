import { createEffect, createSignal } from "solid-js";
import { TabBar } from "../ui/Feedback";
import { t } from "../i18n";
import type { StructureSection } from "../types";

export function StructureTabs(props: { sections: StructureSection[] }) {
  const initial =
    props.sections.find(
      (section) =>
        location.hash === `#${section.key === "foreign" ? "foreign-keys" : section.key}`,
    )?.key ||
    props.sections[0]?.key ||
    "columns";
  const [active, setActive] = createSignal(initial);
  createEffect(() => {
    const activeKey = active();
    for (const section of props.sections) {
      section.panel.hidden = section.key !== activeKey;
    }
  });
  const tabs = () =>
    props.sections.map((section) => ({
      id: section.key,
      label: section.label,
      badge: section.count,
    }));
  return (
    <div class="at-section-tabs-host" role="tablist" aria-label={t("Table structure sections")}>
      <TabBar tabs={tabs()} active={active()} onSelect={(id) => setActive(id)} />
    </div>
  );
}

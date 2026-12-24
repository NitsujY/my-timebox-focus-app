import type { ReactNode } from "react";
import type { Task } from "../../lib/todoist/types";

export function AgentQueues({
  waiting,
  running,
  review,
  renderTask,
}: {
  waiting: Task[];
  running: Task[];
  review: Task[];
  renderTask: (task: Task) => ReactNode;
}) {
  const lanes = [
    { title: "Needs your answer", icon: "?", color: "text-orange-300", tasks: waiting },
    { title: "Agent running", icon: "▶", color: "text-sky-300", tasks: running },
    { title: "Ready for review", icon: "▤", color: "text-emerald-300", tasks: review },
  ];
  return (
    <>
      {lanes
        .filter((lane) => lane.tasks.length > 0)
        .map((lane) => (
          <section key={lane.title} className="queue-lane">
            <h2 className={`queue-heading ${lane.color}`}>
              <span aria-hidden="true" className="w-4 text-center">
                {lane.icon}
              </span>
              {lane.title}
              <span className="ml-auto font-mono tabular-nums">{lane.tasks.length}</span>
            </h2>
            <ul>{lane.tasks.map(renderTask)}</ul>
          </section>
        ))}
    </>
  );
}

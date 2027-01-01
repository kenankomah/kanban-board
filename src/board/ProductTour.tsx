import { useEffect, useState } from "react";
import { Dialog } from "./Dialog";

const features = [
  {
    name: "Boards",
    title: "See work move.",
    intro: "Drag tasks between lanes and follow your team’s progress.",
    caption:
      "Move “Build signup flow” from Todo to Doing. Your teammates see the change live.",
  },
  {
    name: "Briefs",
    title: "Start with a brief.",
    intro: "Turn a brief into a draft board and review the tasks.",
    caption:
      "Choose Create board from brief in Board actions. Paste Markdown, generate a draft and review the tasks.",
    panel: "New board from brief",
    prompt: "Launch a private beta for 50 teams.",
    rows: [
      ["01", "Set up the waitlist"],
      ["02", "Design the invitation email"],
      ["03", "Test the signup flow"],
    ],
  },
  {
    name: "Sprints",
    title: "Plan your sprint.",
    intro: "Ask AI for a plan, check dependencies and approve tasks.",
    caption:
      "Open Plan and enter a goal. Preview the proposal on your board, then apply the changes you approve.",
    panel: "Sprint planner",
    prompt: "Get the beta ready by Friday",
    rows: [
      ["Mon", "Build signup flow"],
      ["Wed", "Test invitations after signup"],
      ["Fri", "Send the first 50 invites"],
    ],
  },
  {
    name: "Ask AI",
    title: "Ask your board.",
    intro: "Find blockers and trace the answer back to your tasks.",
    caption:
      "Open Ask this board in Board actions. Ask about blockers and check the cited tasks before changing priorities.",
    panel: "Ask this board",
    prompt: "What’s blocking the beta launch?",
    rows: [
      ["PL-3", "Invitation tests depend on signup."],
      ["PL-2", "Signup is still in progress."],
      ["Next", "Finish signup, then test invitations."],
    ],
  },
  {
    name: "GitHub",
    title: "Follow the code.",
    intro: "Link a pull request to move a task into review.",
    caption:
      "In a linked repository, include PL-2 in the pull request title. Mark it ready for review. Your team decides when it’s done.",
    panel: "GitHub activity",
    prompt: "PR #42 · PL-2 Build signup flow",
    rows: [
      ["09:12", "Pull request linked to PL-2"],
      ["09:14", "Marked ready for review"],
      ["PL-2", "Doing → Review"],
    ],
  },
];

const lanes = [
  { name: "Todo", tasks: ["Write launch notes", "Build signup flow"] },
  { name: "Doing", tasks: ["Test invitations"] },
  { name: "Done", tasks: ["Create wireframes", "Set brand colours"] },
];

function Preview({
  feature,
  second,
  running,
}: {
  feature: (typeof features)[number];
  second: number;
  running: boolean;
}) {
  return (
    <div className="tour-frame" aria-hidden="true" data-running={running}>
      <div className="flex items-center justify-between border-0 border-b border-solid border-line px-[3%] py-[1.3%]">
        <span className="brand text-[3.2cqw]">AgentLane</span>
        <span className="rounded-control bg-accent px-[1.7%] py-[0.8%] text-[2.1cqw] font-semibold text-on-accent">
          {feature.rows ? feature.name : "+ New task"}
        </span>
      </div>
      {feature.rows ? (
        <div className="mx-auto mt-[3%] w-[84%]">
          <div className="font-serif text-[5cqw]">{feature.panel}</div>
          <div className="my-[3%] rounded-control border border-solid border-input bg-field p-[2%]">
            {feature.prompt}
          </div>
          {feature.rows.map(([key, label], i) => (
            <div
              key={key}
              className="mb-[2%] flex rounded-control border border-solid border-line bg-surface p-[2%] motion-safe:transition-opacity motion-safe:duration-500"
              style={{ opacity: !running || second >= i * 2 ? 1 : 0.18 }}
            >
              <strong className="w-[16%] font-mono text-accent">{key}</strong>
              {label}
            </div>
          ))}
        </div>
      ) : (
        <div className="px-[4%] pt-[1.5%]">
          <div className="font-serif text-[6.6cqw] tracking-tight">
            Platform Launch
          </div>
          <div className="my-[2%] text-[2.3cqw] text-muted">
            5 tasks · 2 completed
          </div>
          <div className="grid grid-cols-3 gap-[3%]">
            {lanes.map(({ name, tasks }, lane) => (
              <div
                key={name}
                className="border-0 border-t border-solid border-ink"
              >
                <div className="my-[6%] flex justify-between font-serif text-[3.5cqw]">
                  {name}
                  <span>+</span>
                </div>
                {tasks.map((task, i) => (
                  <div
                    key={task}
                    className="tour-task"
                    data-moved={lane === 0 && i === 1 && second >= 3}
                  >
                    {task}
                    <div className="mt-auto flex items-center justify-between font-mono text-[2cqw] text-muted">
                      <span
                        className={
                          lane === 2
                            ? "h-[0.6cqw] w-1/3 bg-complete"
                            : "h-[0.6cqw] w-1/5 bg-accent"
                        }
                      />
                      PL-{[1, 3, 4][lane] + i}
                    </div>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      )}
      <div className="absolute inset-x-0 bottom-0 h-1 bg-line">
        <div
          className="h-full bg-accent"
          style={{ width: `${(100 * second) / duration}%` }}
        />
      </div>
    </div>
  );
}

const duration = 12;
const total = duration * features.length;

function timestamp(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function TourPlayer({
  suspended,
  onWatch,
}: {
  suspended: boolean;
  onWatch?: () => void;
}) {
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(
    () => !window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  const index = Math.min(Math.floor(time / duration), features.length - 1);
  const feature = features[index];
  const finished = time === total;

  const preview = Boolean(onWatch);
  useEffect(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    function pause() {
      if (motion.matches) setPlaying(false);
    }
    motion.addEventListener("change", pause);
    return () => motion.removeEventListener("change", pause);
  }, []);

  useEffect(() => {
    if (!playing || suspended || finished) return;
    const timer = window.setInterval(() => {
      if (!document.hidden)
        setTime((t) => (preview ? (t + 1) % total : Math.min(total, t + 1)));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [playing, suspended, finished, preview]);

  const running = playing && !finished;
  function jump(i: number) {
    setTime(((i + features.length) % features.length) * duration);
  }

  return (
    <section
      aria-label={onWatch ? "Feature previews" : "Demo chapters"}
      className={onWatch ? "tour-preview" : "flex flex-col gap-3"}
    >
      <div>
        <div aria-live={running ? "off" : "polite"}>
          <div className="font-mono text-xs font-bold tracking-widest text-accent uppercase">
            0{index + 1} / 0{features.length} · {feature.name}
          </div>
          {onWatch ? (
            <>
              <h2 className="my-3 font-serif text-[clamp(32px,5vw,58px)] leading-none font-normal tracking-[-0.05em]">
                {feature.title}
              </h2>
              <p className="min-h-[3em] max-w-[45ch] text-sm leading-normal text-balance sm:text-[15px]">
                {feature.intro}
              </p>
            </>
          ) : (
            <p className="mt-2 min-h-[6em] text-sm leading-normal sm:min-h-[3em] sm:text-base">
              {feature.caption}
            </p>
          )}
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {onWatch && (
            <button
              className="primary flex items-center gap-2 px-3 text-sm"
              onClick={(event) => {
                // WebKit doesn't focus pointer-activated buttons before showModal().
                event.currentTarget.focus({ preventScroll: true });
                onWatch();
              }}
              aria-haspopup="dialog"
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 18 18"
                aria-hidden="true"
              >
                <circle cx="9" cy="9" r="8" stroke="currentColor" fill="none" />
                <path d="M7 5.5v7L13 9Z" fill="currentColor" />
              </svg>
              Watch full demo
            </button>
          )}
          <div className="tour-controls">
            <button
              aria-label="Previous feature"
              onClick={() => jump(index - 1)}
            >
              ‹
            </button>
            {features.map(({ name }, i) => (
              <button
                key={name}
                aria-label={name}
                aria-pressed={i === index}
                onClick={() => jump(i)}
              >
                {onWatch ? <span /> : name}
              </button>
            ))}
            <button aria-label="Next feature" onClick={() => jump(index + 1)}>
              ›
            </button>
            <button
              aria-label={running ? "Pause" : finished ? "Replay" : "Play"}
              onClick={() => {
                if (finished) setTime(0);
                setPlaying(!running);
              }}
            >
              <svg
                aria-hidden="true"
                width="14"
                height="14"
                viewBox="0 0 14 14"
                fill="currentColor"
              >
                <path
                  d={running ? "M3 1h3v12H3zM9 1h3v12H9z" : "M2 1v12l11-6z"}
                />
              </svg>
            </button>
          </div>
        </div>
      </div>
      <Preview
        key={index}
        feature={feature}
        running={running && !suspended}
        second={finished ? duration : time % duration}
      />
      {!onWatch && (
        <div className="flex items-center gap-3 font-mono text-xs text-muted">
          <input
            type="range"
            aria-label="Demo position"
            aria-valuetext={`${time} of ${total} seconds`}
            max={total}
            value={time}
            onChange={(event) => setTime(event.target.valueAsNumber)}
            className="m-0 min-w-0 flex-1 cursor-pointer p-0 accent-accent"
          />
          {timestamp(time)} / {timestamp(total)}
        </div>
      )}
    </section>
  );
}

export function ProductTour({ suspended }: { suspended: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <TourPlayer suspended={suspended || open} onWatch={() => setOpen(true)} />
      {open && (
        <Dialog wide title="AgentLane demo" close={() => setOpen(false)}>
          <TourPlayer suspended={false} />
        </Dialog>
      )}
    </>
  );
}

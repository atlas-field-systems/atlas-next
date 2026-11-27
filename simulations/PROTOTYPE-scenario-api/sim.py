"""PROTOTYPE, throwaway. Answers issue #41: what does writing a Scenario feel like?

Nothing here talks to a real Core or gateway. A tiny in-memory stand-in plays
both, and every step is printed so you can see what a Scenario caused.
Time runs 200x faster than the Scenario's clock.
"""

import asyncio
import inspect
import math
from dataclasses import dataclass, field
from typing import Awaitable, Callable

SPEEDUP = 200
_start: float | None = None


def now() -> float:
    """Scenario time in seconds since the run started."""
    return (asyncio.get_running_loop().time() - (_start or 0)) * SPEEDUP


def log(who: str, what: str) -> None:
    print(f"  t={now():6.1f}s  {who:<10} {what}")


async def wait(seconds: float) -> None:
    """Wait in Scenario time."""
    await asyncio.sleep(seconds / SPEEDUP)


class ExpectationFailed(Exception):
    pass


async def expect(what: str, check: Callable[[], bool], within: float) -> None:
    """Fails the run unless `check` becomes true within `within` Scenario seconds."""
    start = now()
    while now() - start <= within:
        if check():
            log("expect", f"PASS  {what} (after {now() - start:.1f}s)")
            return
        await wait(0.5)
    log("expect", f"FAIL  {what} (not true within {within}s)")
    raise ExpectationFailed(what)


# ---- What Core would hold. In the real thing this is Core's picture. ----

@dataclass
class TaskView:
    task_id: str
    asset: str
    command: dict
    state: str = "pending"
    reason: str | None = None


@dataclass
class AssetView:
    name: str
    in_contact: bool = True
    position: tuple[float, float, float] = (0, 0, 0)
    battery: float = 100.0
    observations: list[dict] = field(default_factory=list)


class _FakeCore:
    def __init__(self) -> None:
        self.assets: dict[str, AssetView] = {}
        self.tasks: dict[str, TaskView] = {}
        self.sim_assets: dict[str, "SimulatedAsset"] = {}


# ---- A Simulated Asset with the D99 movement model built in. ----

TaskHandler = Callable[["RunningTask"], Awaitable[None]]


@dataclass
class RunningTask:
    view: TaskView
    asset: "SimulatedAsset"

    @property
    def command(self) -> dict:
        return self.view.command

    async def report(self, state: str, reason: str | None = None) -> None:
        self.view.state, self.view.reason = state, reason
        log(self.asset.name, f"task {self.view.task_id} -> {state}" + (f" ({reason})" if reason else ""))

    async def fail(self, reason: str) -> None:
        await self.report("failed", reason)

    async def do_default(self) -> None:
        """Run the built-in behavior for this Command."""
        await self.asset._default(self)


class SimulatedAsset:
    def __init__(self, core: _FakeCore, name: str, speed: float, drain_per_min: float,
                 commands: list[str]) -> None:
        self.core, self.name, self.speed, self.drain = core, name, speed, drain_per_min
        self.commands = commands
        self.handlers: dict[str, TaskHandler] = {}
        self.quiet = False
        self.view = AssetView(name)
        core.assets[name] = self.view
        log(name, f"connects to gateway (IP Fieldlink), registers, commands={commands}")

    def on_task(self, command: str):
        """Replace the built-in behavior for one Command. The handler may call task.do_default()."""
        def register(fn: TaskHandler) -> TaskHandler:
            self.handlers[command] = fn
            return fn
        return register

    async def report_observation(self, label: str, photo: str | None = None) -> None:
        obs = {"label": label, "where": self.view.position, "object": photo}
        if photo:
            log(self.name, f"uploads Object {photo!r}")
        self.view.observations.append(obs)
        log(self.name, f"reports Observation {label!r} at {self.view.position[:2]}")

    def go_quiet(self) -> None:
        """Close the link: the IP Fieldlink marks the Asset out of contact."""
        self.quiet = True
        self.view.in_contact = False
        log(self.name, "goes quiet (socket closed)")

    def come_back(self) -> None:
        self.quiet = False
        self.view.in_contact = True
        log(self.name, "comes back (same link identity, same Asset ID)")

    async def _run(self, task: TaskView) -> None:
        running = RunningTask(task, self)
        await running.report("running")
        handler = self.handlers.get(task.command["name"])
        await (handler(running) if handler else self._default(running))

    async def _default(self, task: RunningTask) -> None:
        name = task.command["name"]
        if name in ("takeoff", "land"):
            await wait(5)
        elif name == "move-to":
            x, y, z = self.view.position
            tx, ty = task.command["x"], task.command["y"]
            dist = math.dist((x, y), (tx, ty))
            steps = max(1, int(dist / self.speed / 2))
            for i in range(1, steps + 1):
                await wait(2)
                if self.quiet:
                    return
                f = i / steps
                self.view.position = (x + (tx - x) * f, y + (ty - y) * f, z)
                self.view.battery -= self.drain * 2 / 60
        if not self.quiet:
            await task.report("done")


# ---- The Operator: what a Scenario does through the Core API. ----

class Operator:
    def __init__(self, core: _FakeCore) -> None:
        self.core = core
        self._n = 0

    async def send(self, asset: SimulatedAsset, command: str, **args: float) -> str:
        self._n += 1
        task_id = f"T{self._n}"
        view = TaskView(task_id, asset.name, {"name": command, **args})
        self.core.tasks[task_id] = view
        log("operator", f"sends {command} {args or ''} to {asset.name} -> task {task_id}")
        asyncio.get_running_loop().create_task(asset._run(view))
        return task_id

    def task(self, task_id: str) -> TaskView:
        return self.core.tasks[task_id]

    def asset(self, asset: SimulatedAsset) -> AssetView:
        return self.core.assets[asset.name]


# ---- The Simulator: what a Scenario function receives. ----

class Sim:
    def __init__(self) -> None:
        self._core = _FakeCore()

    def drone(self, name: str, speed: float = 10, drain_per_min: float = 2) -> SimulatedAsset:
        return SimulatedAsset(self._core, name, speed, drain_per_min,
                              ["takeoff", "land", "move-to", "return-home"])

    def operator(self) -> Operator:
        return Operator(self._core)


def scenario(description: str):
    """Marks a function as a Scenario. Its parameters are what the Simulator TUI lets you configure."""
    def mark(fn):
        fn.scenario_description = description
        return fn
    return mark


def run(fn, **settings) -> bool:
    params = {k: v.default for k, v in inspect.signature(fn).parameters.items() if k != "sim"}
    params.update(settings)
    print(f"\n=== Scenario {fn.__name__}: {fn.scenario_description}")
    print(f"    settings: {params}\n")
    async def main():
        global _start
        _start = asyncio.get_running_loop().time()
        await fn(Sim(), **params)

    try:
        asyncio.run(main())
        print("\n=== PASSED")
        return True
    except ExpectationFailed as e:
        print(f"\n=== FAILED: {e}")
        return False

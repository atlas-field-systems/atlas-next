"""Scenario 2: changing behavior. One drone refuses work; another spots something."""

from sim import Sim, expect, scenario, wait


@scenario("A drone with a rotor fault fails takeoff. A healthy one flies out and photographs a vehicle.")
async def faulty_drone(sim: Sim, fault: str = "Rotor 3 not spinning"):
    broken = sim.drone("broken")
    scout = sim.drone("scout", speed=15)
    op = sim.operator()

    # Override one Command. Everything else keeps the built-in behavior.
    @broken.on_task("takeoff")
    async def refuse(task):
        await wait(1)
        await task.fail(fault)

    # Wrap the built-in behavior: fly normally, then report what it saw on arrival.
    @scout.on_task("move-to")
    async def fly_and_look(task):
        await task.do_default()
        await scout.report_observation("vehicle", photo="vehicle.jpg")

    bad = await op.send(broken, "takeoff")
    await expect("the broken drone's takeoff fails with its reason",
                 lambda: op.task(bad).state == "failed" and op.task(bad).reason == fault, within=5)

    await op.send(scout, "takeoff")
    await wait(6)
    await op.send(scout, "move-to", x=150, y=0)
    await expect("an Observation of a vehicle reaches Core",
                 lambda: any(o["label"] == "vehicle" for o in op.asset(scout).observations), within=30)

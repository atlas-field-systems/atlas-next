from dataclasses import dataclass


@dataclass(frozen=True)
class AssetType:
    name: str
    speed: float
    grounded: tuple[str, ...]
    airborne: tuple[str, ...]

    def available_commands(self, altitude: float) -> tuple[str, ...]:
        return self.airborne if altitude > 0 else self.grounded

    def description(self, *, camera: bool = False):
        commands = tuple(dict.fromkeys((*self.grounded, *self.airborne)))
        reports = ["position", "battery", "observation"]
        if camera:
            reports.append("camera")
        settings = []
        if commands:
            reports.append("setting")
            settings.append("pause")
        return {
            "type": self.name,
            "commands": commands,
            "reports": reports,
            "settings": settings,
        }


GROUND = ("move-to", "return-home")
AIRBORNE = (*GROUND, "land")
TYPES = {
    kind.name: kind
    for kind in (
        AssetType("quadcopter", 20, ("takeoff",), AIRBORNE),
        AssetType("fixed-wing", 40, ("takeoff",), AIRBORNE),
        AssetType("rover", 5, GROUND, GROUND),
        AssetType("sensor", 0, (), ()),
    )
}

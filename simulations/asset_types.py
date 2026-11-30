from dataclasses import dataclass


@dataclass(frozen=True)
class AssetType:
    name: str
    speed: float
    commands: tuple[str, ...]

    def description(self, *, camera: bool = False):
        reports = ["position", "battery", "observation"]
        if camera:
            reports.append("camera")
        settings = []
        if self.commands:
            reports.append("setting")
            settings.append("pause")
        return {
            "type": self.name,
            "commands": self.commands,
            "reports": reports,
            "settings": settings,
        }


GROUND = ("move-to", "return-home")
FLIGHT = ("takeoff", "land", *GROUND)
TYPES = {
    kind.name: kind
    for kind in (
        AssetType("quadcopter", 20, FLIGHT),
        AssetType("fixed-wing", 40, FLIGHT),
        AssetType("rover", 5, GROUND),
        AssetType("sensor", 0, ()),
    )
}

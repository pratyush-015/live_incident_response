import { World } from '../build/lib/kit.mjs'
import { writeFileSync } from 'node:fs'
const world = new World({
  orgId: 'flytbase',
  drones: 4,
  seed: 42,
  speed: 1,
  tickMs: 500,
  home: { latitude: 18.5613, longitude: 73.6944 },
  homeElevation: 560,
})
world.start()
world.command({ deviceId: 'drone-1', type: 'takeoff' })
const frames = []
for (let i = 0; i < 140; i++) {
  if (i === 50) world.command({ deviceId: 'drone-1', type: 'land' })
  world.step()
  if (i % 2)
    frames.push(
      Object.fromEntries(
        Array.from(world.drones, ([id, d]) => {
          const global_position = d.globalPosition(0)
          delete global_position.timestamp
          const battery = d.batteryPayload()
          if (id === 'drone-2') battery.cell_health = { cycles: 47, condition: 'nominal' }
          return [
            id,
            {
              battery,
              attitude: d.attitude(),
              global_position,
              flight_status: d.flightStatus(),
              heartbeat: { connected: true },
            },
          ]
        }),
      ),
    )
}
writeFileSync('flight.json', JSON.stringify(frames))

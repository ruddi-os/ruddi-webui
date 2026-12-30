// SPDX-License-Identifier: AGPL-3.0-or-later
import type { SystemInfo } from '../api/types.ts'
import { Facts } from '../components/ui.tsx'
import { useI18n } from '../i18n/context.ts'

export function DeviceFacts({ info, detailed = false }: { info: SystemInfo; detailed?: boolean }) {
  const { t, fmt } = useI18n()
  const d = t.device
  const items: (readonly [string, string])[] = [
    [d.hostname, info.hostname],
    [d.model, info.model],
    [d.version, info.version],
    [d.uptime, fmt.duration(info.uptimeSeconds)],
    [
      d.memory,
      d.memoryValue(fmt.bytes(info.memory.availableBytes), fmt.bytes(info.memory.totalBytes)),
    ],
    [d.clock, d.clockStates[info.clock]],
  ]
  if (info.temperatureCelsius !== null)
    items.push([d.temperature, fmt.celsius(info.temperatureCelsius)])
  if (detailed) {
    items.push(
      [d.coreVersion, info.coreVersion],
      [d.build, info.build],
      [d.profile, d.profiles[info.profile]],
      [d.zram, fmt.bytes(info.memory.zramUsedBytes)],
      [
        d.data,
        `${fmt.bytes(info.dataPartition.usedBytes)} / ${fmt.bytes(info.dataPartition.totalBytes)}`,
      ],
    )
  }
  return <Facts items={items} />
}

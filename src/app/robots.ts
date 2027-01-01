import type { MetadataRoute } from 'next'
import { headers } from 'next/headers'
import { discoveryRobots, discoverySurface } from './platform-discovery'

export default async function robots(): Promise<MetadataRoute.Robots> {
  const host = (await headers()).get('host')
  return discoveryRobots(discoverySurface(host))
}

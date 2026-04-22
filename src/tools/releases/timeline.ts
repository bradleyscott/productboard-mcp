import { BaseTool } from '../base.js';
import { ProductboardAPIClient, buildEntityParams } from '@api/client.js';
import { Logger } from '@utils/logger.js';
import { Permission, AccessLevel } from '@auth/permissions.js';

interface ReleaseTimelineParams {
  release_group_id?: string;
  date_from?: string;
  date_to?: string;
  include_features?: boolean;
}

export class ReleaseTimelineTool extends BaseTool<ReleaseTimelineParams> {
  constructor(apiClient: ProductboardAPIClient, logger: Logger) {
    super(
      'pb_release_timeline',
      'Get release timeline with features and milestones',
      {
        type: 'object',
        properties: {
          release_group_id: {
            type: 'string',
            description: 'Filter by release group',
          },
          date_from: {
            type: 'string',
            format: 'date',
            description: 'Start date for timeline (YYYY-MM-DD)',
          },
          date_to: {
            type: 'string',
            format: 'date',
            description: 'End date for timeline (YYYY-MM-DD)',
          },
          include_features: {
            type: 'boolean',
            default: true,
            description: 'Include features in timeline',
          },
        },
      },
      {
        requiredPermissions: [Permission.RELEASES_READ],
        minimumAccessLevel: AccessLevel.READ,
        description: 'Requires read access to releases',
      },
      apiClient,
      logger
    );
  }

  protected async executeInternal(params: ReleaseTimelineParams = {}): Promise<unknown> {
    this.logger.info('Getting release timeline');

    let allReleases = await this.apiClient.getAllV2Entities<any>('/entities', buildEntityParams('release', ['name', 'release_date', 'state', 'description']));

    // Apply filters
    if (params.release_group_id) {
      allReleases = allReleases.filter((r: any) => {
        const rels: any[] = r.relationships?.data ?? [];
        return rels.some((rel: any) =>
          (rel.type === 'parent' || rel.type === 'release_group') && rel.target?.id === params.release_group_id
        );
      });
    }
    if (params.date_from) {
      allReleases = allReleases.filter((r: any) => {
        const f = r.fields || r;
        const date = f.release_date || f.date;
        return date && date >= params.date_from!;
      });
    }
    if (params.date_to) {
      allReleases = allReleases.filter((r: any) => {
        const f = r.fields || r;
        const date = f.release_date || f.date;
        return date && date <= params.date_to!;
      });
    }

    // Sort by date ascending
    allReleases.sort((a: any, b: any) => {
      const fa = a.fields || a;
      const fb = b.fields || b;
      const da = fa.release_date || fa.date || '';
      const db = fb.release_date || fb.date || '';
      return da.localeCompare(db);
    });

    // Optionally fetch features and group by release
    const featuresByRelease: Map<string, any[]> = new Map();
    const includeFeatures = params.include_features !== false;
    if (includeFeatures) {
      const allFeatures = await this.apiClient.getAllV2Entities<any>(
        '/entities', buildEntityParams('feature', ['name', 'status'])
      );
      for (const feat of allFeatures) {
        const rels: any[] = feat.relationships?.data ?? [];
        const releaseRel = rels.find((r: any) => r.type === 'release');
        if (releaseRel?.target?.id) {
          const rid = releaseRel.target.id;
          if (!featuresByRelease.has(rid)) featuresByRelease.set(rid, []);
          featuresByRelease.get(rid)!.push(feat);
        }
      }
    }

    if (allReleases.length === 0) {
      return { content: [{ type: 'text', text: 'No releases found matching the specified criteria.' }] };
    }

    const lines: string[] = [`Release Timeline (${allReleases.length} releases):\n`];
    for (const r of allReleases) {
      const f = r.fields || r;
      const date = f.release_date || f.date || 'No date';
      const status = f.state?.name || f.status?.name || f.status || 'Unknown';
      lines.push(`📅 ${date}  •  ${f.name || 'Untitled'} (ID: ${r.id})`);
      lines.push(`   Status: ${status}`);
      const features = featuresByRelease.get(r.id);
      if (features?.length) {
        lines.push(`   Features (${features.length}):`);
        for (const feat of features) {
          const ff = feat.fields || feat;
          const fStatus = ff.status?.name || ff.status || '';
          lines.push(`     ⤷ ${ff.name || 'Untitled'} (ID: ${feat.id})${fStatus ? ` [${fStatus}]` : ''}`);
        }
      }
      lines.push('');
    }

    return { content: [{ type: 'text', text: lines.join('\n') }] };
  }
}

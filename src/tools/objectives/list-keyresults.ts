import { BaseTool } from '../base.js';
import { ProductboardAPIClient } from '@api/client.js';
import { Logger } from '@utils/logger.js';
import { Permission, AccessLevel } from '@auth/permissions.js';

interface ListKeyResultsParams {
  objective_id?: string;
  metric_type?: 'number' | 'percentage' | 'currency';
  limit?: number;
  offset?: number;
}

export class ListKeyResultsTool extends BaseTool<ListKeyResultsParams> {
  constructor(apiClient: ProductboardAPIClient, logger: Logger) {
    super(
      'pb_keyresult_list',
      'List key results with optional filtering',
      {
        type: 'object',
        properties: {
          objective_id: {
            type: 'string',
            description: 'Filter by objective ID',
          },
          metric_type: {
            type: 'string',
            enum: ['number', 'percentage', 'currency'],
            description: 'Filter by metric type',
          },
          limit: {
            type: 'number',
            minimum: 1,
            maximum: 100,
            default: 20,
            description: 'Maximum number of key results to return',
          },
          offset: {
            type: 'number',
            minimum: 0,
            default: 0,
            description: 'Number of key results to skip',
          },
        },
      },
      {
        requiredPermissions: [Permission.OBJECTIVES_READ],
        minimumAccessLevel: AccessLevel.READ,
        description: 'Requires read access to objectives',
      },
      apiClient,
      logger
    );
  }

  protected async executeInternal(params: ListKeyResultsParams = {}): Promise<unknown> {
    this.logger.info('Listing key results', { objective_id: params.objective_id });

    let allKeyResults: any[] = [];

    if (params.objective_id) {
      // Fetch key results for a specific objective via sub-resource endpoint
      const response = await this.apiClient.get<any>(`/objectives/${params.objective_id}/key-results`);
      const data = response?.data ?? response;
      allKeyResults = Array.isArray(data) ? data : [];
    } else {
      // No objective_id: fetch all objectives, then collect their key results
      const objectives = await this.apiClient.getAllV2Entities<any>('/entities', { 'type[]': 'objective' });
      for (const obj of objectives) {
        try {
          const response = await this.apiClient.get<any>(`/objectives/${obj.id}/key-results`);
          const data = response?.data ?? response;
          if (Array.isArray(data)) {
            allKeyResults.push(...data.map((kr: any) => ({ ...kr, _objectiveId: obj.id })));
          }
        } catch {
          // Skip objectives with no key results or access errors
        }
      }
    }

    // Client-side filtering by metric_type
    if (params.metric_type) {
      allKeyResults = allKeyResults.filter((kr: any) => {
        const f = kr.fields || kr;
        return (f.metric_type || kr.metric_type) === params.metric_type;
      });
    }

    const limit = params.limit || 20;
    const offset = params.offset || 0;
    const keyResults = allKeyResults.slice(offset, offset + limit);

    const formatted = keyResults.map((kr: any, i: number) => {
      const f = kr.fields || kr;
      const objectiveId = kr._objectiveId || params.objective_id || f.objective_id;
      return `${offset + i + 1}. ${f.name || kr.name || 'Untitled Key Result'} (ID: ${kr.id})\n` +
        `   Type: ${f.metric_type || kr.metric_type || 'Unknown'}\n` +
        (f.current_value !== undefined ? `   Current: ${f.current_value}\n` : '') +
        (kr.current_value !== undefined && f.current_value === undefined ? `   Current: ${kr.current_value}\n` : '') +
        (f.target_value !== undefined ? `   Target: ${f.target_value}\n` : '') +
        (kr.target_value !== undefined && f.target_value === undefined ? `   Target: ${kr.target_value}\n` : '') +
        (objectiveId ? `   Objective ID: ${objectiveId}\n` : '');
    });

    const summary = keyResults.length > 0
      ? `Found ${allKeyResults.length} key results, showing ${keyResults.length}:\n\n` + formatted.join('\n')
      : 'No key results found.' + (!params.objective_id ? ' (Tip: provide objective_id to search within a specific objective)' : '');

    return { content: [{ type: 'text', text: summary }] };
  }
}
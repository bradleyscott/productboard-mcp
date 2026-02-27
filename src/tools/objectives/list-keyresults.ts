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
    this.logger.info('Listing key results');

    const queryParams: Record<string, any> = { 'type[]': 'keyResult' };

    const response = await this.apiClient.makeRequest({
      method: 'GET',
      endpoint: '/entities',
      params: queryParams,
    });

    let allKeyResults: any[] = Array.isArray((response as any)?.data) ? (response as any).data : [];

    // Client-side filtering
    if (params.objective_id) {
      allKeyResults = allKeyResults.filter((kr: any) => {
        const f = kr.fields || kr;
        return f.objective?.id === params.objective_id || f.objective_id === params.objective_id;
      });
    }
    const limit = params.limit || 20;
    const offset = params.offset || 0;
    const keyResults = allKeyResults.slice(offset, offset + limit);

    const formatted = keyResults.map((kr: any, i: number) => {
      const f = kr.fields || kr;
      return `${offset + i + 1}. ${f.name || 'Untitled Key Result'}\n` +
        `   Type: ${f.metric_type || kr.type || 'Unknown'}\n` +
        (f.current_value !== undefined ? `   Current: ${f.current_value}\n` : '') +
        (f.target_value !== undefined ? `   Target: ${f.target_value}\n` : '') +
        (f.objective_id ? `   Objective: ${f.objective_id}\n` : '');
    });

    const summary = keyResults.length > 0
      ? `Found ${allKeyResults.length} key results, showing ${keyResults.length}:\n\n` + formatted.join('\n')
      : 'No key results found.';

    return { content: [{ type: 'text', text: summary }] };
  }
}
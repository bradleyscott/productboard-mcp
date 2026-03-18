import { BaseTool } from '../base.js';
import { ProductboardAPIClient } from '@api/client.js';
import { Logger } from '@utils/logger.js';
import { Permission, AccessLevel } from '@auth/permissions.js';

interface GetFeatureParams {
  id: string;
  fields?: string[];
}

export class GetFeatureTool extends BaseTool<GetFeatureParams> {
  constructor(apiClient: ProductboardAPIClient, logger: Logger) {
    super(
      'pb_feature_get',
      'Get detailed information about a specific feature including relationships and custom fields',
      {
        type: 'object',
        required: ['id'],
        properties: {
          id: {
            type: 'string',
            description: 'Feature ID',
          },
          fields: {
            type: 'array',
            items: { type: 'string' },
            description: 'Specific fields to request (e.g. ["timeframe", "name", "status"]). If omitted, returns all default fields. Use this to request non-default fields like "timeframe".',
          },
        },
      },
      {
        requiredPermissions: [Permission.FEATURES_READ],
        minimumAccessLevel: AccessLevel.READ,
        description: 'Requires read access to features',
      },
      apiClient,
      logger
    );
  }

  protected async executeInternal(params: GetFeatureParams): Promise<unknown> {
    this.logger.info('Getting feature details', { featureId: params.id });

    // Only send fields[] when explicitly provided — otherwise the API returns
    // its full default field set (including custom fields).
    const queryParams: Record<string, any> = {};
    if (params.fields && params.fields.length > 0) {
      params.fields.forEach((f, i) => {
        queryParams[`fields[${i}]`] = f;
      });
    }

    const response = await this.apiClient.get(`/entities/${params.id}`, queryParams);

    return {
      success: true,
      data: (response as any).data || response,
    };
  }
}

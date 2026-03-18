import { BaseTool } from '../base.js';
import { ProductboardAPIClient, buildEntityParams } from '@api/client.js';
import { Logger } from '@utils/logger.js';
import { Permission, AccessLevel } from '@auth/permissions.js';
interface ProductHierarchyParams {
  product_id?: string;
  depth?: number;
  include_features?: boolean;
}

export class ProductHierarchyTool extends BaseTool<ProductHierarchyParams> {
  constructor(apiClient: ProductboardAPIClient, logger: Logger) {
    super(
      'pb_product_hierarchy',
      'Get the complete product hierarchy tree',
      {
        type: 'object',
        properties: {
          product_id: {
            type: 'string',
            description: 'Root product ID (optional, defaults to all top-level products)',
          },
          depth: {
            type: 'integer',
            minimum: 1,
            maximum: 5,
            default: 3,
            description: 'Maximum depth of hierarchy to retrieve',
          },
          include_features: {
            type: 'boolean',
            default: false,
            description: 'Include features under each product (fetches all features with pagination)',
          },
        },
      },
      {
        requiredPermissions: [Permission.PRODUCTS_READ],
        minimumAccessLevel: AccessLevel.READ,
        description: 'Requires read access to products',
      },
      apiClient,
      logger
    );
  }

  protected async executeInternal(params: ProductHierarchyParams): Promise<unknown> {
    this.logger.info('Getting product hierarchy');

    let products = await this.apiClient.getAllV2Entities<any>(
      '/entities', buildEntityParams('product', ['name'])
    );

    // Client-side filtering by parent
    if (params.product_id) {
      products = products.filter((p: any) => {
        const f = p.fields || p;
        return f.parent?.id === params.product_id;
      });
    }

    // Fetch features and group by parent product
    const featuresByProduct: Map<string, any[]> = new Map();
    if (params.include_features) {
      const allFeatures = await this.apiClient.getAllV2Entities<any>(
        '/entities', buildEntityParams('feature', ['name', 'status', 'timeframe'])
      );
      for (const feat of allFeatures) {
        const rels = feat.relationships?.data;
        if (!Array.isArray(rels)) continue;
        const parent = rels.find((r: any) => r.type === 'parent');
        const productId = parent?.target?.id;
        if (productId) {
          if (!featuresByProduct.has(productId)) {
            featuresByProduct.set(productId, []);
          }
          featuresByProduct.get(productId)!.push(feat);
        }
      }
    }

    const formatTree = (items: any[], indent = 0): string =>
      items.map(p => {
        const f = p.fields || p;
        let line = `${'  '.repeat(indent)}• ${f.name || 'Untitled'} (ID: ${p.id})\n`;
        const productFeatures = featuresByProduct.get(p.id);
        if (productFeatures?.length) {
          line += `${'  '.repeat(indent + 1)}${productFeatures.length} features:\n`;
          line += productFeatures.map((feat: any) => {
            const ff = feat.fields || {};
            const tf = ff.timeframe;
            const tfStr = tf?.startDate ? ` [${tf.startDate} to ${tf.endDate}]` : '';
            return `${'  '.repeat(indent + 2)}⤷ ${ff.name || 'Untitled Feature'} (ID: ${feat.id})${tfStr}\n`;
          }).join('');
        }
        if (p.children?.length) {
          line += formatTree(p.children, indent + 1);
        }
        return line;
      }).join('');

    let totalFeatures = 0;
    for (const feats of featuresByProduct.values()) totalFeatures += feats.length;

    const summary = products.length > 0
      ? `Product hierarchy (${products.length} products` +
        (params.include_features ? `, ${totalFeatures} features mapped` : '') +
        `):\n\n` + formatTree(products)
      : 'No products found.';

    return { content: [{ type: 'text', text: summary }] };
  }
}

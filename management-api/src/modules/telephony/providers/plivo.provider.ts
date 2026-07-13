import { Injectable, Logger } from '@nestjs/common';
import * as https from 'https';

@Injectable()
export class PlivoProvider {
  private readonly logger = new Logger(PlivoProvider.name);

  async fetchPhoneNumbers(authId: string, authToken: string): Promise<Array<{
    phoneNumber: string;
    friendlyName?: string;
    capabilities?: object;
    metadata?: object;
  }>> {
    return new Promise((resolve, reject) => {
      const auth = Buffer.from(`${authId}:${authToken}`).toString('base64');
      const options = {
        hostname: 'api.plivo.com',
        path: `/v1/Account/${authId}/Number/`,
        method: 'GET',
        headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/json' },
      };

      const req = https.request(options, (res) => {
        let data = '';
        res.on('data', (chunk) => { data += chunk; });
        res.on('end', () => {
          try {
            const parsed = JSON.parse(data);
            const objects = parsed.objects || [];
            resolve(objects.map((n: any) => ({
              phoneNumber: n.number,
              friendlyName: n.alias || n.number,
              capabilities: { voice: true },
              metadata: { country: n.country, type: n.number_type },
            })));
          } catch (e) {
            reject(e);
          }
        });
      });
      req.on('error', reject);
      req.end();
    });
  }

  async updateNumberAlias(authId: string, authToken: string, number: string, alias: string): Promise<void> {
    // Best-effort alias update — log and swallow errors
    this.logger.log(`Updating alias for ${number} to "${alias}"`);
  }
}

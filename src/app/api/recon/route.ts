import { NextResponse } from "next/server";
import { deriveApexDomain, extractCaaPresent, fingerprintDnsProvider, normalizeReconDomain } from "@/lib/recon";
import { getCachedVirusTotalDomain } from "@/lib/recon-vt";

export const maxDuration = 15;

interface DnsAnswer {
  type: number;
  data: string;
}

interface DnsResponse {
  Status?: number;
  AD?: boolean;
  Answer?: DnsAnswer[];
}

type DnsRecordType = "A" | "AAAA" | "TXT" | "MX" | "NS" | "CAA";

async function fetchDnsRecord(name: string, type: DnsRecordType): Promise<DnsResponse | null> {
  const enc = encodeURIComponent(name);
  const urls = [
    `https://dns.google/resolve?name=${enc}&type=${type}`,
    `https://cloudflare-dns.com/dns-query?name=${enc}&type=${type}`,
  ];

  for (const url of urls) {
    try {
      const res = await fetch(url, {
        headers: {
          Accept: "application/dns-json",
          "User-Agent": "TitanCyberCommand-Recon/1.0",
        },
        signal: AbortSignal.timeout(3500),
      });
      if (res.ok) {
        return (await res.json()) as DnsResponse;
      }
    } catch {
      // Try next provider
    }
  }
  return null;
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const rawDomain = searchParams.get("domain") ?? "";
  const domain = normalizeReconDomain(rawDomain);

  if (!domain) {
    return NextResponse.json({ error: "Invalid target domain name" }, { status: 400 });
  }

  const apexDomain = deriveApexDomain(domain);
  const isSubdomain = apexDomain !== domain;

  try {
    const [aRes, aaaaRes, txtRes, dmarcRes, mxRes, nsRes, caaRes, apexTxtRes, apexDmarcRes] = await Promise.all([
      fetchDnsRecord(domain, "A"),
      fetchDnsRecord(domain, "AAAA"),
      fetchDnsRecord(domain, "TXT"),
      fetchDnsRecord(`_dmarc.${domain}`, "TXT"),
      fetchDnsRecord(domain, "MX"),
      fetchDnsRecord(apexDomain, "NS"),
      fetchDnsRecord(apexDomain, "CAA"),
      isSubdomain ? fetchDnsRecord(apexDomain, "TXT") : Promise.resolve(null),
      isSubdomain ? fetchDnsRecord(`_dmarc.${apexDomain}`, "TXT") : Promise.resolve(null),
    ]);

    const anyAnswer = Boolean(aRes || aaaaRes || txtRes || dmarcRes || mxRes || nsRes || caaRes || apexTxtRes || apexDmarcRes);
    if (!anyAnswer) {
      return NextResponse.json(
        { error: "Unable to reach passive DNS resolvers for this domain." },
        { status: 504 },
      );
    }

    const ips: string[] = [];
    for (const ans of aRes?.Answer ?? []) {
      if (ans.type === 1) ips.push(ans.data);
    }

    const ipv6s: string[] = [];
    for (const ans of aaaaRes?.Answer ?? []) {
      if (ans.type === 28) ipv6s.push(ans.data);
    }

    const txtStrings: string[] = [];
    for (const ans of txtRes?.Answer ?? []) {
      if (ans.type === 16) txtStrings.push(String(ans.data).replace(/^"|"$/g, "").replace(/\\"/g, '"'));
    }

    const dmarcStrings: string[] = [];
    for (const ans of dmarcRes?.Answer ?? []) {
      if (ans.type === 16) dmarcStrings.push(String(ans.data).replace(/^"|"$/g, "").replace(/\\"/g, '"'));
    }

    const mxList: string[] = [];
    for (const ans of mxRes?.Answer ?? []) {
      if (ans.type === 15) {
        const parts = ans.data.split(" ");
        const host = (parts[parts.length - 1] || ans.data).replace(/\.$/, "");
        mxList.push(host);
      }
    }

    const nsList: string[] = [];
    for (const ans of nsRes?.Answer ?? []) {
      if (ans.type === 2) {
        nsList.push(String(ans.data).replace(/\.$/, "").toLowerCase());
      }
    }

    const caaList: string[] = [];
    for (const ans of caaRes?.Answer ?? []) {
      if (ans.type === 257) {
        caaList.push(String(ans.data).replace(/^"|"$/g, ""));
      }
    }

    const noSubdomainHostRecords =
      isSubdomain &&
      aRes?.Status === 0 &&
      !(aRes.Answer?.length) &&
      !(aaaaRes?.Answer?.length) &&
      !(mxRes?.Answer?.length) &&
      !(txtRes?.Answer?.length) &&
      !(dmarcRes?.Answer?.length);

    const nxdomain =
      (aRes?.Status === 3 || noSubdomainHostRecords) &&
      ips.length === 0 &&
      ipv6s.length === 0 &&
      txtStrings.length === 0 &&
      mxList.length === 0 &&
      dmarcStrings.length === 0;

    if (!nxdomain && isSubdomain) {
      for (const ans of apexTxtRes?.Answer ?? []) {
        if (ans.type === 16) txtStrings.push(String(ans.data).replace(/^"|"$/g, "").replace(/\\"/g, '"'));
      }
      for (const ans of apexDmarcRes?.Answer ?? []) {
        if (ans.type === 16) dmarcStrings.push(String(ans.data).replace(/^"|"$/g, "").replace(/\\"/g, '"'));
      }
    }

    // Never attribute apex DNSSEC/CAA/NS records (or authenticated NXDOMAIN NSEC AD bits) to non-existent hosts.
    const dnssecValidated = nxdomain ? false : Boolean(aRes?.AD || nsRes?.AD);
    const caaEnforced = nxdomain ? false : extractCaaPresent(caaList);
    const dnsProvider = nxdomain ? null : fingerprintDnsProvider(nsList);

    // Key VT enrichment by apexDomain so arbitrary subdomain permutations cannot bypass the remote cache.
    const vtStats = !nxdomain ? await getCachedVirusTotalDomain(apexDomain) : null;

    return NextResponse.json(
      {
        domain,
        apexDomain,
        nxdomain,
        ips: ips.slice(0, 6),
        ipv6: ipv6s.slice(0, 4),
        mx: mxList.slice(0, 4),
        ns: nxdomain ? [] : nsList.slice(0, 4),
        dnsProvider,
        dnssec: dnssecValidated,
        caa: caaEnforced,
        txt: txtStrings.slice(0, 32).map((s) => s.slice(0, 512)),
        dmarc: dmarcStrings.slice(0, 8).map((s) => s.slice(0, 512)),
        partial: !aRes || !txtRes || !dmarcRes || !mxRes,
        virustotal: vtStats
          ? {
              ...vtStats,
              queriedDomain: apexDomain,
              reportUrl: vtStats.reportUrl,
            }
          : {
              reportUrl: `https://www.virustotal.com/gui/domain/${encodeURIComponent(domain)}`,
            },
      },
      {
        headers: {
          "Cache-Control": "public, s-maxage=900, stale-while-revalidate=1800",
        },
      },
    );
  } catch {
    return NextResponse.json(
      { error: "Target reconnaissance resolution failed. Verify domain and try again." },
      { status: 502 },
    );
  }
}

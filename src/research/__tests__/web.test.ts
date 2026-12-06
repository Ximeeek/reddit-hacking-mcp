import { describe, expect, it } from "vitest"

import { COMMUNITIES, DEFAULT_ROUTES, inferTopic, selectCommunities, selectSearchCommunities } from "../catalog"
import { matchQuery, queryGroups } from "../matching"
import { getWebResearchPlan, WEB_AUDITED_AT, WEB_TOPICS } from "../web"

describe("web bug-bounty research routing", () => {
  it.each([
    ["bug bounty methodology", "bug_bounty"],
    ["BOLA API authorization", "api_security"],
    ["broken object-level authorisation", "api_security"],
    ["insecure direct object reference", "api_security"],
    ["API pentest", "api_security"],
    ["BOPLA", "api_security"],
    ["GraphQL resolver authorization", "api_security"],
    ["IDOR cross tenant isolation", "api_security"],
    ["mass assignment", "api_security"],
    ["JWT validation", "web_authentication"],
    ["OAuth account linking", "web_authentication"],
    ["OAuth2 redirect URI", "web_authentication"],
    ["OpenID Connect", "web_authentication"],
    ["authentication testing", "web_authentication"],
    ["SSO password reset", "web_authentication"],
    ["session cookie security", "web_authentication"],
    ["CORS credentials", "web_client_security"],
    ["CORS session bug bounty", "web_client_security"],
    ["cross-site scripting", "web_client_security"],
    ["postMessage origin", "web_client_security"],
    ["DOM clobbering", "web_client_security"],
    ["XSS file upload", "web_client_security"],
    ["SSRF IMDSv2 AWS", "web_server_security"],
    ["API SSRF", "web_server_security"],
    ["API request smuggling", "web_server_security"],
    ["server-side request forgery", "web_server_security"],
    ["IMDSv2", "web_server_security"],
    ["request smuggling", "web_server_security"],
    ["HTTP desynchronization", "web_server_security"],
    ["cache-key injection", "web_server_security"],
    ["cache poisoning", "web_server_security"],
    ["cache deception", "web_server_security"],
    ["SQL injection", "web_server_security"],
    ["OpenAPI authenticated recon", "web_recon"],
    ["API recon", "web_recon"],
    ["JavaScript source maps", "web_recon"],
    ["business logic payments", "business_logic"],
    ["race condition checkout", "business_logic"],
    ["logika biznesowa płatności", "business_logic"],
    ["triage IDOR impact", "bounty_reporting"],
    ["bug report reproducibility", "bounty_reporting"],
    ["web hacking", "web_security"],
    ["BurpSuite", "web_security"],
    ["OWASP ZAP", "web_security"],
  ])("routes %s to %s without guessing anti-cheat", (query, topic) => {
    expect(inferTopic(query)).toBe(topic)
  })

  it.each(WEB_TOPICS)("keeps %s routes narrow and returns an evidence plan", (topic) => {
    const route = selectSearchCommunities(topic)
    expect(route.length).toBeLessThanOrEqual(6)
    expect(route.every((item) => item.webRole === "core" || item.webRole === "supporting")).toBe(true)
    expect(route.some((item) => /cheat|game/i.test(item.name))).toBe(false)
    expect(route.map((item) => item.name)).toEqual(DEFAULT_ROUTES[topic])
    const plan = getWebResearchPlan("web research", topic)!
    expect(plan.auditedAt).toBe(WEB_AUDITED_AT)
    expect(plan.queryVariants.length).toBeGreaterThan(2)
    expect(plan.primaryReferences.length).toBeGreaterThan(0)
    expect(plan.evidenceChecklist.some((line) => /original/i.test(line))).toBe(true)
  })

  it("offers context on demand without silently adding unrelated communities", () => {
    expect(
      getWebResearchPlan("GraphQL Hasura IDOR", "api_security")!.contextualSources.map((item) => item.subreddit),
    ).toEqual(["graphql"])
    expect(
      getWebResearchPlan("SSRF AWS IMDS", "web_server_security")!.contextualSources.map((item) => item.subreddit),
    ).toContain("aws")
    expect(
      getWebResearchPlan("CORS credentials", "web_client_security")!.contextualSources.map((item) => item.subreddit),
    ).toContain("webdev")
    expect(getWebResearchPlan("OpenAPI DAST", "web_recon")!.contextualSources.map((item) => item.subreddit)).toContain(
      "devsecops",
    )
    expect(getWebResearchPlan("IDOR", "api_security")!.contextualSources).toEqual([])
    expect(getWebResearchPlan("EAC HWID", "anti_cheat")).toBeUndefined()
  })

  it("keeps restricted references opt-in and preserves the earlier audit", () => {
    const ordinary = selectCommunities("bug_bounty")
    expect(ordinary.some((item) => item.name === "hackerone")).toBe(false)
    expect(selectCommunities("bug_bounty", true).some((item) => item.name === "hackerone")).toBe(true)
    expect(COMMUNITIES.find((item) => item.name === "netsec")!.priorEvidence!.checkedAt).toBe("2026-12-05")
    expect(COMMUNITIES.find((item) => item.name === "netsec")!.topics).toContain("exploit_development")
    expect(COMMUNITIES.find((item) => item.name === "ReverseEngineering")!.checkedAt).toBe("2026-12-05")
    expect(COMMUNITIES.some((item) => item.name.toLowerCase() === "web_security")).toBe(false)
  })
})

describe("explicit vulnerability aliases", () => {
  it.each([
    ["XSS", "cross-site scripting"],
    ["SQLi", "SQL injection"],
    ["SSRF", "server-side request forgery"],
    ["CSRF", "cross-site request forgery"],
    ["IDOR", "insecure direct object reference"],
    ["BOLA", "broken object-level authorization"],
    ["BFLA", "broken function level authorization"],
    ["JWT", "JSON Web Token"],
    ["SSTI", "server-side template injection"],
    ["request smuggling", "HTTP desynchronization"],
    ["race condition", "race conditions"],
  ])("normalizes %s and %s in both directions", (short, long) => {
    expect(matchQuery(short, long).exact).toBe(true)
    expect(matchQuery(long, short).exact).toBe(true)
    expect(queryGroups(long)).toHaveLength(1)
  })

  it.each([
    ["BOLA", "BFLA"],
    ["IDOR", "BOLA"],
    ["OAuth", "OIDC"],
    ["XSS", "CSRF"],
    ["cache poisoning", "cache deception"],
    ["JWT", "SAML"],
    ["SSTI", "client-side template injection"],
  ])("does not claim related concepts are exact aliases: %s / %s", (first, second) => {
    expect(matchQuery(first, second).exact).toBe(false)
  })
})

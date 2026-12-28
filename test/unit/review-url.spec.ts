import { describe, expect, it } from 'vitest';
import { buildPlatformButtons, normalizeReviewUrl } from '../../apps/server/src/modules/workspace/review-url.js';

describe('platform review links', () => {
  const direct = 'imeituan://www.meituan.com/mrn?mrn_biz=group&mrn_entry=review-edit-page&mrn_component=review-edit-page&shopId=123';
  const dianping = 'dianping://picassobox?contenttype=1&food=1&refertype=0&checkdraft=true&ismodal=true&referid=shop123&dotsource=200&picassoid=ugc-addcontent-post%2Findex-bundle.js&loadstrategy=1&present=true&isShowLoading=false&notitlebar=1&needLogin=true&isshowloading=true&divaminversion=1.1.1137&disabledroplet=true';
  it.each(['http://www.meituan.com/shop/123', 'http://m.dianping.com/shop/1', 'https://short.example.org/abc'])('accepts a web link on any domain %s', (value) => {
    expect(normalizeReviewUrl(value)).toBe(value);
  });
  it.each(['http:meituan.com', 'http://meituan.com@evil.com', 'https://meituan.com@evil.com', 'javascript:alert(1)'])('rejects unsafe target %s', (value) => {
    expect(() => normalizeReviewUrl(value)).toThrow();
  });
  it('prioritizes the default platform and only publishes valid links', () => {
    expect(buildPlatformButtons({
      meituanReviewUrl: 'https://www.meituan.com/shop/1',
      dianpingReviewUrl: 'javascript:alert(1)',
      defaultPlatform: 'meituan',
    })).toEqual([{ platform: 'meituan', label: '美团', url: 'https://www.meituan.com/shop/1' }]);
  });
  it('accepts a shop-specific editor link only for Meituan', () => {
    expect(normalizeReviewUrl(direct, 'meituan')).toBe(direct);
    expect(() => normalizeReviewUrl(direct, 'dianping')).toThrow();
    expect(buildPlatformButtons({ meituanReviewUrl: direct })).toEqual([
      { platform: 'meituan', label: '美团', url: direct },
    ]);
  });
  it.each([
    direct.replace('/mrn?', '/other?'),
    direct.replace('www.meituan.com', 'www.example.com'),
    direct.replace('shopId=123', 'shopId='),
    direct + '&shopId=124',
    direct + '&entryId=456',
    direct + '&userId=123',
    direct + '&redirect=https%3A%2F%2Fexample.com',
  ])('rejects unrelated or account-specific deep links', (value) => {
    expect(() => normalizeReviewUrl(value, 'meituan')).toThrow();
  });
  it('publishes the supported Dianping shop editor route only for Dianping', () => {
    expect(normalizeReviewUrl(dianping, 'dianping')).toBe(dianping);
    expect(() => normalizeReviewUrl(dianping, 'meituan')).toThrow();
    expect(buildPlatformButtons({ dianpingReviewUrl: dianping })).toEqual([
      { platform: 'dianping', label: '大众点评', url: dianping },
    ]);
  });
  it.each([
    dianping.replace('picassobox', 'shopinfo'),
    dianping.replace('index-bundle.js', 'other-bundle.js'),
    dianping.replace('needLogin=true', 'needLogin=false'),
    dianping.replace('refertype=0', 'refertype=1'),
    dianping + '&referid=other',
    dianping + '&session_id=test',
  ])('rejects Dianping links outside the validated editor route', (value) => {
    expect(() => normalizeReviewUrl(value, 'dianping')).toThrow();
  });
});

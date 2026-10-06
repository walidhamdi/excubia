import { parseListOptions } from './list-options';

describe('parseListOptions', () => {
  it('rien de demande : rien d impose — la liste reste complete', () => {
    expect(parseListOptions({})).toEqual({});
  });

  it('borne limit dans [1, 500]', () => {
    expect(parseListOptions({ limit: '10000' })).toEqual({ limit: 500 });
    expect(parseListOptions({ limit: '0' })).toEqual({ limit: 1 });
    expect(parseListOptions({ limit: '-5' })).toEqual({ limit: 1 });
  });

  it('ignore un limit ou un offset illisible, et un offset nul ou negatif', () => {
    expect(parseListOptions({ limit: 'abc', offset: 'x' })).toEqual({});
    expect(parseListOptions({ offset: '0' })).toEqual({});
    expect(parseListOptions({ offset: '-3' })).toEqual({});
  });

  it('transmet errorCode et offset', () => {
    expect(
      parseListOptions({ errorCode: 'E42', limit: '20', offset: '40' }),
    ).toEqual({
      errorCode: 'E42',
      limit: 20,
      offset: 40,
    });
  });
});

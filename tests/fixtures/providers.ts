export const arxivResponse = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:arxiv="http://arxiv.org/schemas/atom">
  <entry>
    <id>http://arxiv.org/abs/2504.01234v2</id>
    <published>2025-04-02T10:00:00Z</published>
    <title>Residual sampling</title>
    <summary>We compare residual sampling and uniform points.</summary>
    <author><name>A. Chen</name></author>
    <arxiv:doi>10.1234/example</arxiv:doi>
  </entry>
</feed>`;

export const crossrefResponse = {
  message: { items: [{
    DOI: '10.1234/example',
    title: ['Residual sampling'],
    abstract: '<jats:p>We compare residual sampling and uniform points.</jats:p>',
    published: { 'date-parts': [[2025, 4, 2]] },
    URL: 'https://doi.org/10.1234/example',
    author: [{ given: 'A.', family: 'Chen' }],
  }] },
};

export const aiResponse = (content: string) => ({ choices: [{ message: { content } }] });
export const invalidAiResponse = { choices: [{ message: { content: null } }] };

export function assignmentSelection(input, people, videos) {
  const recipients = input.all ? people : [...new Set(Array.isArray(input.people) ? input.people : [])];
  const selected = [...new Set(Array.isArray(input.videos) ? input.videos : [])];
  if (!recipients.length || !selected.length) {
    throw Object.assign(new Error('Select at least one person and one video.'), { status: 400 });
  }
  if (recipients.some(id => !people.includes(id)) || selected.some(id => !videos.includes(id))) {
    throw Object.assign(new Error('Someone or a video is no longer available. Reopen the form and try again.'), { status: 409 });
  }
  return { recipients, selected };
}

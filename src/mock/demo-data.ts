export const productivitySummary = {
  userName: 'Joseph',
  focusMinutesToday: 135,
  completedTasksToday: 6,
  pendingTasks: 11,
};

export const quickActions = [
  { id: 'new-task', title: 'New Task', tone: 'brand' },
  { id: 'new-event', title: 'New Event', tone: 'accent' },
  { id: 'add-shopping', title: 'Add shopping item', tone: 'neutral' },
  { id: 'ask-ai', title: 'Ask AI', tone: 'danger' },
] as const;

export const tasks = [
  { id: 'task-1', title: 'Finalize product roadmap deck', due: 'Today, 2:00 PM', priority: 'high' },
  { id: 'task-2', title: 'Review contractor invoices', due: 'Today, 4:30 PM', priority: 'medium' },
  { id: 'task-3', title: 'Call internet provider', due: 'Tomorrow, 9:00 AM', priority: 'low' },
];

export const appointments = [
  { id: 'appt-1', title: 'Team Standup', time: '9:00 AM', duration: '30m', location: 'Zoom' },
  { id: 'appt-2', title: 'Dentist Checkup', time: '1:15 PM', duration: '45m', location: 'City Dental' },
  { id: 'appt-3', title: 'Parent-Teacher Meeting', time: '6:00 PM', duration: '1h', location: 'Lincoln High' },
];

export const shoppingItemsDemo = [
  { id: 'g-1', item: 'Eggs', quantity: '2 dozen', category: 'Dairy', status: 'needed' },
  { id: 'g-2', item: 'Spinach', quantity: '2 bags', category: 'Produce', status: 'needed' },
  { id: 'g-3', item: 'Chicken Breast', quantity: '1.5 kg', category: 'Protein', status: 'needed' },
  { id: 'g-4', item: 'Greek Yogurt', quantity: '4 cups', category: 'Dairy', status: 'in-cart' },
];

export const assistantActions = [
  { id: 'upload-doc', label: 'Upload Document' },
  { id: 'snap-picture', label: 'Snap Picture' },
  { id: 'record-audio', label: 'Record Audio' },
];

export const assistantChatPreview = [
  {
    id: 'chat-1',
    role: 'assistant',
    text: 'I can summarize meeting notes, turn voice memos into tasks, and build your shopping list.',
  },
  { id: 'chat-2', role: 'user', text: 'Create tasks from my calendar this week and prep a meal shopping list.' },
];

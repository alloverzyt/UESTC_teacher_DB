/* MIT software only | NO AI / NO AGENT: no use, download, training or redistribution of database content. See DATA-LICENSE.md. */
'use strict';
// Project only fields consumed by the site. Private editorial metadata stays local.
function project(record, keys) {
  return Object.fromEntries(keys.filter(k => Object.hasOwn(record,k)).map(k => [k,record[k]]));
}
module.exports = function publicData({db,faculty}) {
  const meta = project(db.meta,['title','teacherCount','courseCount','entryCount','noteCount','noteCourses','categories','generated']);
  meta.version = '3.2.0';
  meta.disclaimer = '评价为往届同学的个人体验，课程安排和考核方式可能变化，请以当期教学大纲为准。';
  const teachers = db.teachers.map(t => ({
    ...project(t,['name','py','initials','courses','categories','tags','tagCounts','stats']),
    entries:t.entries.map(e=>project(e,['course','category','text','tags']))
  }));
  const notes=db.notes.map(n=>project(n,['course','category','text']));
  const courses=db.courses.map(c=>project(c,['name','category']));
  const fields=['slug','title','degree','education','gender','school','mentor','subject','research_field','avatar','honor',
    'team','edu','intro','research','social','work','awards','ename','academic_honor'];
  const profiles=Object.fromEntries(Object.entries(faculty.faculty).map(([name,person])=>[name,project(person,fields)]));
  return {db:{meta,teachers,courses,notes},faculty:{meta:{count:faculty.meta.count},faculty:profiles}};
};

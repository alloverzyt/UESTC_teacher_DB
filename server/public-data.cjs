/* MIT software only | NO AI dataset harvesting or replication; student-directed API queries allowed. See DATA-LICENSE.md. */
'use strict';
// Project only fields consumed by the site. Private editorial metadata stays local.
function project(record, keys) {
  return Object.fromEntries(keys.filter(k => Object.hasOwn(record,k)).map(k => [k,record[k]]));
}
module.exports = function publicData({db,faculty}) {
  const meta = project(db.meta,['title','teacherCount','reviewedTeacherCount','courseCount','entryCount','noteCount','noteCourses','generated']);
  meta.version = '4.0.0';
  meta.disclaimer = '评价内容基于往届同学选课经验经 AI 精准重写与语义归纳，课程安排和考核方式可能变化，请以当期教学大纲为准。';
  const teachers = db.teachers.map(t => ({
    ...project(t,['name','py','initials','courses','courseTags','courseTagCounts','tags','tagCounts','stats']),
    entries:t.entries.map(e=>project(e,['course','courseTags','text','tags','fromCourseNote']))
  }));
  const notes=db.notes.map(n=>project(n,['course','courseTags','text','tags']));
  const courses=db.courses.map(c=>project(c,['name','courseTags','isSport']));
  const fields=['slug','title','degree','education','gender','school','mentor','subject','research_field','avatar','honor',
    'team','edu','intro','research','social','work','awards','ename','academic_honor'];
  const profiles=Object.fromEntries(Object.entries(faculty.faculty).map(([name,person])=>[name,project(person,fields)]));
  return {db:{meta,teachers,courses,notes},faculty:{meta:{count:faculty.meta.count},faculty:profiles}};
};

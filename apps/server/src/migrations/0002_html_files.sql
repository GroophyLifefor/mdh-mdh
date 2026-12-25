-- .html files next to .md, .yml and .yaml.
ALTER TABLE nodes DROP CONSTRAINT nodes_file_extension;
ALTER TABLE nodes ADD CONSTRAINT nodes_file_extension CHECK (kind = 'dir' OR path ~* '\.(md|yml|yaml|html)$');

-- NOT VALID: a folder called "x.html" was allowed until now. Such a folder must not stop the server from starting;
-- new and changed rows are checked.
ALTER TABLE nodes DROP CONSTRAINT nodes_dir_not_file_name;
ALTER TABLE nodes ADD CONSTRAINT nodes_dir_not_file_name CHECK (kind = 'file' OR path !~* '\.(md|yml|yaml|html)$') NOT VALID;
